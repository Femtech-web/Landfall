// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @notice QIE ID resolution, as exposed by QIE's metadata contracts on mainnet.
interface IQieMetadata {
    function resolveMetadata(string calldata domain, string calldata key) external view returns (string memory);
}

/// @title Sureword
/// @notice Backed commercial promises with records nobody can forge. A client (the promisor) and a freelancer (the
/// beneficiary) both sign a commitment: an amount, a delivery deadline, a rejection window and a payment window. The
/// promisor backs a share of it from a reserve that cannot back anything else at the same time. Outcomes come only from
/// the parties' own actions and the clock:
///   KEPT       paid in full before settlement (backing released)
///   REJECTED   the promisor rejected the delivery within the window, with a public reason hash (deemed acceptance otherwise)
///   MISSED     unpaid when due: anyone may settle, and the backing goes to the beneficiary ("missed recorded terms",
///              which is not a judgement of misconduct)
///   KEPT LATE  paid in full after a miss (the record shows both)
///   LAPSED     the beneficiary never marked delivery: no record against the promisor
///   CANCELLED  both parties agreed
/// No owner, no fees, no upgrade path, no oracle. What it can hold is capped at deployment (`maxHeld`) until it is reviewed.
contract Sureword is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Commitment {
        address promisor;
        address beneficiary;
        /// A QIE ID the beneficiary is paid through ("" for none). When set, it must resolve to `beneficiary` at opening.
        string beneficiaryName;
        uint256 amount;
        /// Share of `amount` backed from the promisor's reserve, in basis points (0 to 10,000).
        uint16 backingBps;
        uint64 deliverBy;
        uint32 rejectWindow;
        uint32 payWindow;
        /// keccak256 of the agreed terms (scope, deliverables); the terms themselves stay off-chain.
        bytes32 termsHash;
        uint256 salt;
    }

    enum Status {
        None,
        Open,
        Delivered,
        Rejected,
        Kept,
        Missed,
        Lapsed,
        Cancelled
    }

    struct State {
        Status status;
        bool late;
        uint64 deliveredAt;
        uint64 deliverBy;
        uint32 rejectWindow;
        uint32 payWindow;
        address promisor;
        address beneficiary;
        uint128 amount;
        uint128 paid;
        uint128 backing;
        bytes32 deliverableHash;
    }

    /// @notice What a promisor's history shows. Only this contract's outcomes write it.
    struct Record {
        uint32 opened;
        uint32 kept;
        uint32 keptLate;
        uint32 rejected;
        uint32 missed;
        uint128 volumeKept;
    }

    bytes32 public constant COMMITMENT_TYPEHASH = keccak256(
        "Commitment(address promisor,address beneficiary,string beneficiaryName,uint256 amount,uint16 backingBps,uint64 deliverBy,uint32 rejectWindow,uint32 payWindow,bytes32 termsHash,uint256 salt)"
    );
    bytes32 public constant CANCEL_TYPEHASH = keccak256("Cancel(bytes32 id)");
    uint256 public constant MAX_WINDOW = 90 days;

    IERC20 public immutable token;
    IQieMetadata public immutable freeIds;
    IQieMetadata public immutable paidIds;
    /// Most this contract may hold across all reserves and allocations.
    uint256 public immutable maxHeld;
    uint256 public totalHeld;

    mapping(address promisor => uint256) public reserveOf;
    mapping(address promisor => uint256) public allocatedOf;
    mapping(bytes32 id => State) public states;
    mapping(address promisor => Record) public records;

    event Deposited(address indexed promisor, address indexed from, uint256 amount);
    event Withdrawn(address indexed promisor, uint256 amount);
    event Opened(bytes32 indexed id, address indexed promisor, address indexed beneficiary, uint256 amount, uint256 backing, uint64 deliverBy);
    event Delivered(bytes32 indexed id, bytes32 deliverableHash);
    event Rejected(bytes32 indexed id, bytes32 reasonHash);
    event Paid(bytes32 indexed id, address indexed payer, uint256 amount, uint256 totalPaid);
    event Kept(bytes32 indexed id, bool late);
    event Missed(bytes32 indexed id, uint256 backingPaid, uint256 stillOwed);
    event Lapsed(bytes32 indexed id);
    event Cancelled(bytes32 indexed id);

    error BadSignature();
    error BadTerms();
    error AlreadyUsed();
    error InsufficientReserve(uint256 needed, uint256 available);
    error NameMismatch(address resolved);
    error WrongStatus(Status status);
    error NotParty();
    error TooEarly();
    error TooLate();
    error Nothing();
    error CapExceeded(uint256 room);

    constructor(IERC20 token_, IQieMetadata freeIds_, IQieMetadata paidIds_, uint256 maxHeld_) EIP712("Sureword", "1") {
        token = token_;
        freeIds = freeIds_;
        paidIds = paidIds_;
        maxHeld = maxHeld_;
    }

    // ---------------------------------------------------------------- reserves

    /// @notice Add to a promisor's reserve. Anyone may fund anyone's reserve (for example a Landfall arrival).
    function depositFor(address promisor, uint256 amount) external nonReentrant {
        if (amount == 0) revert Nothing();
        if (totalHeld + amount > maxHeld) revert CapExceeded(maxHeld - totalHeld);
        totalHeld += amount;
        reserveOf[promisor] += amount;
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(promisor, msg.sender, amount);
    }

    /// @notice Withdraw from your own reserve. Backing allocated to open commitments cannot be withdrawn.
    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0 || amount > reserveOf[msg.sender]) revert Nothing();
        reserveOf[msg.sender] -= amount;
        totalHeld -= amount;
        token.safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    // ---------------------------------------------------------------- commitments

    function commitmentId(Commitment calldata c) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    COMMITMENT_TYPEHASH,
                    c.promisor,
                    c.beneficiary,
                    keccak256(bytes(c.beneficiaryName)),
                    c.amount,
                    c.backingBps,
                    c.deliverBy,
                    c.rejectWindow,
                    c.payWindow,
                    c.termsHash,
                    c.salt
                )
            )
        );
    }

    /// @notice Open a commitment both parties signed (EOA or ERC-1271). Anyone may submit it. The backing is moved from
    /// the promisor's free reserve into allocation, where nothing else can use it until the commitment ends.
    function open(Commitment calldata c, bytes calldata promisorSig, bytes calldata beneficiarySig) external returns (bytes32 id) {
        if (
            c.amount == 0 || c.amount > type(uint128).max || c.backingBps > 10_000 || c.promisor == c.beneficiary
                || c.beneficiary == address(0) || c.deliverBy <= block.timestamp || c.deliverBy > block.timestamp + MAX_WINDOW
                || c.rejectWindow > MAX_WINDOW || c.payWindow > MAX_WINDOW
        ) revert BadTerms();
        id = commitmentId(c);
        if (states[id].status != Status.None) revert AlreadyUsed();
        if (!SignatureChecker.isValidSignatureNow(c.promisor, id, promisorSig)) revert BadSignature();
        if (!SignatureChecker.isValidSignatureNow(c.beneficiary, id, beneficiarySig)) revert BadSignature();
        if (bytes(c.beneficiaryName).length > 0) {
            address resolved = resolve(c.beneficiaryName);
            if (resolved != c.beneficiary) revert NameMismatch(resolved);
        }

        uint256 backing = (c.amount * c.backingBps) / 10_000;
        uint256 free = reserveOf[c.promisor];
        if (backing > free) revert InsufficientReserve(backing, free);
        reserveOf[c.promisor] = free - backing;
        allocatedOf[c.promisor] += backing;

        states[id] = State({
            status: Status.Open,
            late: false,
            deliveredAt: 0,
            deliverBy: c.deliverBy,
            rejectWindow: c.rejectWindow,
            payWindow: c.payWindow,
            promisor: c.promisor,
            beneficiary: c.beneficiary,
            amount: uint128(c.amount),
            paid: 0,
            backing: uint128(backing),
            deliverableHash: bytes32(0)
        });
        records[c.promisor].opened += 1;
        emit Opened(id, c.promisor, c.beneficiary, c.amount, backing, c.deliverBy);
    }

    /// @notice The beneficiary marks delivery, with a hash of what was delivered. This starts the rejection window.
    function markDelivered(bytes32 id, bytes32 deliverableHash) external {
        State storage s = states[id];
        if (msg.sender != s.beneficiary) revert NotParty();
        if (s.status != Status.Open) revert WrongStatus(s.status);
        if (block.timestamp > s.deliverBy) revert TooLate();
        s.status = Status.Delivered;
        s.deliveredAt = uint64(block.timestamp);
        s.deliverableHash = deliverableHash;
        emit Delivered(id, deliverableHash);
    }

    /// @notice The promisor rejects the delivery within the window, with a public reason hash. Visible to everyone,
    /// judged by no one; silence until the window closes is deemed acceptance.
    function reject(bytes32 id, bytes32 reasonHash) external {
        State storage s = states[id];
        if (msg.sender != s.promisor) revert NotParty();
        if (s.status != Status.Delivered) revert WrongStatus(s.status);
        if (block.timestamp > uint256(s.deliveredAt) + s.rejectWindow) revert TooLate();
        s.status = Status.Rejected;
        records[s.promisor].rejected += 1;
        _release(s);
        emit Rejected(id, reasonHash);
    }

    /// @notice Pay toward a commitment. Anyone may pay on the promisor's behalf (for example a Landfall action from
    /// another chain); the payment goes straight to the beneficiary, and never more than what is owed is taken.
    function pay(bytes32 id, uint256 amount) external nonReentrant {
        State storage s = states[id];
        if (s.status != Status.Open && s.status != Status.Delivered && s.status != Status.Missed) revert WrongStatus(s.status);
        uint256 owed = uint256(s.amount) - s.paid;
        if (amount > owed) amount = owed;
        if (amount == 0) revert Nothing();
        s.paid += uint128(amount);
        token.safeTransferFrom(msg.sender, s.beneficiary, amount);
        emit Paid(id, msg.sender, amount, s.paid);
        if (s.paid == s.amount) {
            bool late = s.status == Status.Missed;
            s.status = Status.Kept;
            s.late = late;
            Record storage r = records[s.promisor];
            if (late) r.keptLate += 1;
            else r.kept += 1;
            r.volumeKept += s.amount;
            _release(s);
            emit Kept(id, late);
        }
    }

    /// @notice When due. Due = delivery + rejection window + payment window.
    function dueAt(bytes32 id) public view returns (uint256) {
        State storage s = states[id];
        return uint256(s.deliveredAt) + s.rejectWindow + s.payWindow;
    }

    /// @notice After the due time, anyone may settle an unpaid delivered commitment: the backing goes to the
    /// beneficiary (up to what is owed), the remainder stays owed, and the promisor's record shows a missed term.
    function settle(bytes32 id) external nonReentrant {
        State storage s = states[id];
        if (s.status != Status.Delivered) revert WrongStatus(s.status);
        if (block.timestamp <= dueAt(id)) revert TooEarly();
        uint256 owed = uint256(s.amount) - s.paid;
        uint256 toBeneficiary = s.backing < owed ? s.backing : owed;
        s.status = Status.Missed;
        s.paid += uint128(toBeneficiary);
        allocatedOf[s.promisor] -= s.backing;
        reserveOf[s.promisor] += s.backing - toBeneficiary;
        s.backing = 0;
        records[s.promisor].missed += 1;
        totalHeld -= toBeneficiary;
        if (toBeneficiary > 0) token.safeTransfer(s.beneficiary, toBeneficiary);
        emit Missed(id, toBeneficiary, uint256(s.amount) - s.paid);
        if (s.paid == s.amount) {
            // Fully backed: the beneficiary is whole, but the record keeps the miss.
            s.status = Status.Kept;
            s.late = true;
            records[s.promisor].keptLate += 1;
            emit Kept(id, true);
        }
    }

    /// @notice A commitment the beneficiary never marked delivered by `deliverBy` lapses; anyone may close it, and the
    /// backing returns to the promisor. Nothing is recorded against the promisor.
    function lapse(bytes32 id) external {
        State storage s = states[id];
        if (s.status != Status.Open) revert WrongStatus(s.status);
        if (block.timestamp <= s.deliverBy) revert TooEarly();
        s.status = Status.Lapsed;
        _release(s);
        emit Lapsed(id);
    }

    /// @notice Both parties agree to cancel. Releases the backing; nothing is recorded as kept or missed.
    function cancel(bytes32 id, bytes calldata promisorSig, bytes calldata beneficiarySig) external {
        State storage s = states[id];
        if (s.status != Status.Open && s.status != Status.Delivered) revert WrongStatus(s.status);
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(CANCEL_TYPEHASH, id)));
        if (!SignatureChecker.isValidSignatureNow(s.promisor, digest, promisorSig)) revert BadSignature();
        if (!SignatureChecker.isValidSignatureNow(s.beneficiary, digest, beneficiarySig)) revert BadSignature();
        s.status = Status.Cancelled;
        _release(s);
        emit Cancelled(id);
    }

    // ---------------------------------------------------------------- views

    /// @notice A QIE ID's address as QIE's metadata contracts report it (free IDs first, then paid), or zero.
    function resolve(string calldata name) public view returns (address) {
        address a = _resolveOn(freeIds, name);
        return a != address(0) ? a : _resolveOn(paidIds, name);
    }

    function cancelDigest(bytes32 id) external view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(CANCEL_TYPEHASH, id)));
    }

    // ---------------------------------------------------------------- internals

    function _release(State storage s) private {
        uint256 backing = s.backing;
        if (backing == 0) return;
        s.backing = 0;
        allocatedOf[s.promisor] -= backing;
        reserveOf[s.promisor] += backing;
    }

    function _resolveOn(IQieMetadata registry, string calldata name) private view returns (address) {
        if (address(registry) == address(0)) return address(0);
        try registry.resolveMetadata{gas: 100_000}(name, "evm") returns (string memory value) {
            return _parseAddress(value);
        } catch {
            return address(0);
        }
    }

    function _parseAddress(string memory value) private pure returns (address) {
        bytes memory b = bytes(value);
        if (b.length != 42 || b[0] != "0" || (b[1] != "x" && b[1] != "X")) return address(0);
        uint160 result;
        for (uint256 i = 2; i < 42; i++) {
            uint8 c = uint8(b[i]);
            uint8 v;
            if (c >= 48 && c <= 57) v = c - 48;
            else if (c >= 97 && c <= 102) v = c - 87;
            else if (c >= 65 && c <= 70) v = c - 55;
            else return address(0);
            result = (result << 4) | v;
        }
        return address(result);
    }
}
