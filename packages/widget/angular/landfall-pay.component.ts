/*
 * Landfall's widget as an Angular standalone component. Copy this file into your app: Angular compiles components with
 * its own compiler, so it ships as source rather than inside the package's build.
 *
 *   <landfall-widget network="mainnet" kind="pay" name="shop.qie" amount="25" [lock]="true" (status)="onStatus($event)" />
 *
 * Its selector is not "landfall-pay": that tag belongs to the widget element this component mounts inside itself.
 */
import { type AfterViewInit, Component, ElementRef, EventEmitter, Input, type OnChanges, type OnDestroy, Output, PLATFORM_ID, ViewChild, inject } from "@angular/core";
import { isPlatformBrowser } from "@angular/common";
import {
  type LandfallKind,
  type LandfallSource,
  type LandfallNetwork,
  type LandfallPayOptions,
  type LandfallStatus,
  type LandfallSubmitted,
  type MountedLandfallPay,
  mountLandfallPay,
} from "@uselandfall/widget";

@Component({
  selector: "landfall-widget",
  standalone: true,
  template: "<div #host></div>",
})
export class LandfallPayComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input({ required: true }) network!: LandfallNetwork;
  @Input({ required: true }) kind!: LandfallKind;
  @Input() source?: LandfallSource;
  @Input() amount?: string;
  @Input() to?: string;
  @Input() name?: string;
  @Input() adapter?: string;
  @Input() invoice?: string;
  @Input() planId?: string | number;
  @Input() gas?: boolean;
  @Input() lock = false;
  @Input() origin?: string;

  /** Progress, for display. Confirm a payment on QIE before acting on it. */
  @Output() status = new EventEmitter<LandfallStatus>();
  @Output() submitted = new EventEmitter<LandfallSubmitted>();

  @ViewChild("host", { static: true }) host!: ElementRef<HTMLElement>;

  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  private mounted: MountedLandfallPay | null = null;

  ngAfterViewInit(): void {
    if (!this.browser) return;
    this.mounted = mountLandfallPay(
      this.host.nativeElement,
      this.options(),
      { onStatus: (s) => this.status.emit(s), onSubmitted: (s) => this.submitted.emit(s) },
      this.origin,
    );
  }

  ngOnChanges(): void {
    this.mounted?.update(this.options());
  }

  ngOnDestroy(): void {
    this.mounted?.destroy();
    this.mounted = null;
  }

  private options(): LandfallPayOptions {
    const o: LandfallPayOptions = { network: this.network, kind: this.kind, lock: this.lock };
    if (this.source !== undefined) o.source = this.source;
    if (this.amount !== undefined) o.amount = this.amount;
    if (this.to !== undefined) o.to = this.to;
    if (this.name !== undefined) o.name = this.name;
    if (this.adapter !== undefined) o.adapter = this.adapter;
    if (this.invoice !== undefined) o.invoice = this.invoice;
    if (this.planId !== undefined) o.planId = this.planId;
    if (this.gas !== undefined) o.gas = this.gas;
    return o;
  }
}
