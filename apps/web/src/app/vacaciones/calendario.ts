import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import type { Envelope, VacationCalendarItem } from '../core/api.types';
import {
  addMonths,
  daysInMonth,
  MONTH_NAMES,
  todayInPanama,
  weekday,
} from '../core/dates';
import { fmtDate } from '../core/format';
import { SessionStore } from '../core/session.store';
import { EmptyState } from '../ui/empty-state';
import { Icon } from '../ui/icon';

interface Bar extends VacationCalendarItem {
  /** Grid columns inside the month: the first is the name. */
  from: number;
  to: number;
  label: string;
}

/** Who is, and who will be, on vacation each month (FR-VAC-06). */
@Component({
  selector: 'pt-calendario',
  imports: [EmptyState, Icon],
  template: `
    <div class="month">
      <button
        type="button"
        class="pt-page"
        aria-label="Mes anterior"
        (click)="move(-1)"
      >
        <pt-icon name="chevronLeft" />
      </button>
      <h2 class="month-name" aria-live="polite">{{ title() }}</h2>
      <button
        type="button"
        class="pt-page"
        aria-label="Mes siguiente"
        (click)="move(1)"
      >
        <pt-icon name="chevronRight" />
      </button>
    </div>

    @if (items.error()) {
      <div class="pt-alert pt-alert-danger" role="alert">
        <pt-icon name="warning" />
        <p class="pt-alert-text">
          No pudimos cargar el calendario. Revisa tu conexión e inténtalo de
          nuevo.
        </p>
        <button
          type="button"
          class="pt-btn pt-btn-secondary pt-btn-sm retry"
          (click)="reload()"
        >
          Reintentar
        </button>
      </div>
    } @else if (!items.hasValue()) {
      <p class="pt-hint" aria-busy="true">Cargando calendario…</p>
    } @else if (people().length === 0) {
      <section class="pt-card">
        <pt-empty-state
          icon="calendar"
          title="Nadie de vacaciones"
          text="No hay vacaciones registradas en este mes."
        />
      </section>
    } @else {
      <div class="pt-card scroll">
        <div class="grid" [style.--days]="days().length">
          <div class="row" aria-hidden="true">
            <span></span>
            @for (d of days(); track d.day) {
              <span
                class="day pt-num"
                [class.weekend]="d.weekend"
                [class.today]="d.today"
                >{{ d.day }}</span
              >
            }
          </div>
          <ul>
            @for (p of people(); track p.employeeId) {
              <li class="row">
                <span class="who"
                  ><strong>{{ p.name }}</strong
                  ><span class="pt-cell-sub">{{ p.position }}</span></span
                >
                @for (b of p.bars; track b.id) {
                  <span
                    class="bar"
                    [class.pending]="b.status === 'registrada'"
                    [style.grid-column]="b.from + ' / ' + b.to"
                    [title]="b.label"
                    ><span class="pt-visually-hidden">{{ b.label }}</span></span
                  >
                }
              </li>
            }
          </ul>
        </div>
      </div>
      <p class="pt-hint legend">
        <span class="key"></span>Aprobadas <span class="key pending"></span>Por
        aprobar
      </p>
    }
  `,
  styles: `
    :host {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }
    .month {
      display: flex;
      align-items: center;
      gap: var(--space-3);
    }
    .month-name {
      margin: 0;
      min-width: 11rem;
      text-align: center;
      font: var(--text-heading);
      color: var(--ink);
    }
    .retry {
      margin-left: auto;
    }
    .scroll {
      overflow-x: auto;
    }
    .grid {
      min-width: 760px;
    }
    ul {
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .row {
      display: grid;
      grid-template-columns: 180px repeat(var(--days), minmax(0, 1fr));
      align-items: center;
      padding: var(--space-2) 0;
    }
    li.row {
      border-top: 1px solid var(--line);
    }
    .day {
      text-align: center;
      font: var(--text-small);
      color: var(--ink-muted);
    }
    .weekend {
      opacity: 0.55;
    }
    .today {
      color: var(--ink);
      font-weight: 700;
      text-decoration: underline;
    }
    .who {
      grid-column: 1;
      grid-row: 1;
      overflow-wrap: anywhere;
    }
    .who .pt-cell-sub {
      display: block;
      font: var(--text-small);
      color: var(--ink-muted);
    }
    .bar {
      grid-row: 1;
      height: 20px;
      border-radius: var(--space-1);
      border: 1px solid var(--primary);
      background: var(--primary);
    }
    .bar.pending {
      background: transparent;
      border-style: dashed;
    }
    .legend {
      display: flex;
      align-items: center;
      gap: var(--space-2);
    }
    .key {
      width: 20px;
      height: 12px;
      box-sizing: border-box;
      border: 1px solid var(--primary);
      border-radius: 3px;
      background: var(--primary);
    }
    .key.pending {
      margin-left: var(--space-3);
      background: transparent;
      border-style: dashed;
    }
  `,
})
export class Calendario {
  private readonly session = inject(SessionStore);
  private readonly today = todayInPanama();

  /** `AAAA-MM`. */
  private readonly month = signal(this.today.slice(0, 7));
  private readonly parts = computed(() => {
    const [year, month] = this.month().split('-').map(Number);
    return { year, month, last: daysInMonth(year, month) };
  });
  protected readonly title = computed(() => {
    const { year, month } = this.parts();
    const name = MONTH_NAMES[month - 1];
    return `${name[0].toUpperCase()}${name.slice(1)} ${year}`;
  });
  protected readonly days = computed(() =>
    Array.from({ length: this.parts().last }, (_, i) => {
      const iso = `${this.month()}-${String(i + 1).padStart(2, '0')}`;
      return {
        day: i + 1,
        weekend: weekday(iso) > 4,
        today: iso === this.today,
      };
    }),
  );

  protected readonly items = httpResource<Envelope<VacationCalendarItem[]>>(
    () => {
      const company = this.session.activeCompany();
      return company
        ? {
            url: `/api/v1/companies/${company.id}/vacations/calendar`,
            params: { month: this.month() },
          }
        : undefined;
    },
  );
  /** One row per person, with the days of the month they are away. */
  protected readonly people = computed(() => {
    const items = this.items.hasValue() ? this.items.value().data : [];
    const first = `${this.month()}-01`;
    const last = `${this.month()}-${this.parts().last}`;
    const byId = new Map<
      string,
      { employeeId: string; name: string; position: string; bars: Bar[] }
    >();
    for (const v of items) {
      const row = byId.get(v.employeeId) ?? {
        employeeId: v.employeeId,
        name: `${v.firstName} ${v.lastName}`,
        position: v.position,
        bars: [],
      };
      byId.set(v.employeeId, row);
      const start = v.startDate < first ? first : v.startDate;
      const end = v.endDate > last ? last : v.endDate;
      row.bars.push({
        ...v,
        from: Number(start.slice(8)) + 1,
        to: Number(end.slice(8)) + 2,
        label: `${v.status === 'registrada' ? 'Por aprobar: ' : ''}${fmtDate(v.startDate)} al ${fmtDate(v.endDate)}`,
      });
    }
    return [...byId.values()];
  });

  reload() {
    this.items.reload();
  }

  protected move(step: number) {
    this.month.set(addMonths(`${this.month()}-01`, step).slice(0, 7));
  }
}
