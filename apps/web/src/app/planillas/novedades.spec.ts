import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { button, query } from '../../testing/dom';
import type {
  PayrollNovelty,
  PayrollRunDetail,
  PayrollStatus,
} from '../core/api.types';
import { Novedades } from './novedades';

const BASE = '/api/v1/payroll-runs/r1/novelties';

const OVERTIME: PayrollNovelty = {
  id: 'n1',
  employeeId: 'e1',
  firstName: 'Ana',
  lastName: 'Batista',
  kind: 'horas_extra',
  workDate: '2026-12-10',
  overtimeKind: 'mixta_nocturna',
  hours: '2.50',
  amount: null,
  description: 'Inventario',
  createdBy: 'u1',
  createdAt: '2026-12-14T13:00:00Z',
  warning: null,
  adjusts: null,
};
const BONUS: PayrollNovelty = {
  ...OVERTIME,
  id: 'n2',
  kind: 'bonificacion',
  workDate: null,
  overtimeKind: null,
  hours: null,
  amount: '1250.00',
  description: 'Meta de ventas',
};
const DISCOUNT: PayrollNovelty = {
  ...BONUS,
  id: 'n3',
  employeeId: 'e2',
  firstName: 'Luis',
  lastName: 'Castillo',
  kind: 'descuento',
  amount: '25.50',
  description: 'Uniforme',
};

function run(
  status: PayrollStatus,
  novelties: PayrollNovelty[] = [OVERTIME, BONUS, DISCOUNT],
): PayrollRunDetail {
  return {
    id: 'r1',
    status,
    novelties,
    noveltyWindow: { from: '2026-12-01', to: '2026-12-12' },
    staff: [
      { id: 'e1', firstName: 'Ana', lastName: 'Batista', position: 'Bodega' },
      { id: 'e2', firstName: 'Luis', lastName: 'Castillo', position: 'Caja' },
    ],
    frequency: 'quincenal',
    adjustableRuns: [],
    adjustments: [],
  } as unknown as PayrollRunDetail;
}

const NOV = { id: 'r0', periodStart: '2026-11-16', periodEnd: '2026-11-30' };

describe('Novedades', () => {
  let ctrl: HttpTestingController;

  async function open(detail: PayrollRunDetail, canEdit = true) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    ctrl = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(Novedades);
    fixture.componentRef.setInput('run', detail);
    fixture.componentRef.setInput('canEdit', canEdit);
    const changed: string[] = [];
    fixture.componentInstance.changed.subscribe((m) => changed.push(m));
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const dialog = query<HTMLDialogElement>(el, 'dialog');
    dialog.showModal ??= () => dialog.setAttribute('open', '');
    dialog.close ??= () => {
      dialog.removeAttribute('open');
      dialog.dispatchEvent(new Event('close'));
    };
    const type = async (selector: string, value: string) => {
      const input = query<HTMLInputElement | HTMLSelectElement>(el, selector);
      input.value = value;
      input.dispatchEvent(
        new Event(input.tagName === 'SELECT' ? 'change' : 'input'),
      );
      await settle();
    };
    const pick = async (label: string) => {
      const radio = [...el.querySelectorAll('label.pt-choice')].find((l) =>
        l.textContent?.includes(label),
      );
      query<HTMLInputElement>(radio as Element, 'input').click();
      await settle();
    };
    const submit = async () => {
      query<HTMLFormElement>(el, 'form').dispatchEvent(new Event('submit'));
      await settle();
    };
    /** Lets the request go out, answers it, and waits for the result. */
    const answer = async (
      method: string,
      url: string,
      reply: object,
      status = 200,
    ) => {
      await Promise.resolve();
      const req = ctrl.expectOne({ method, url });
      req.flush(reply, { status, statusText: status === 200 ? 'OK' : 'Err' });
      await new Promise((r) => setTimeout(r));
      await settle();
      return req.request;
    };
    return { el, dialog, settle, type, pick, submit, answer, changed };
  }
  afterEach(() => ctrl.verify());

  const text = (el: Element) =>
    el.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('lists each novedad with its kind, description and quantity (FR-NOV-01)', async () => {
    const { el } = await open(run('borrador'));
    const rows = [...el.querySelectorAll('tbody tr')].map((tr) =>
      [...tr.querySelectorAll('td')].slice(0, 3).map(text),
    );
    expect(rows).toEqual([
      [
        'Ana Batista',
        'Horas extra mixtas nocturnas 10 dic 2026 · Inventario',
        '2.5 h',
      ],
      ['Ana Batista', 'Bonificación Meta de ventas', 'B/. 1,250.00'],
      ['Luis Castillo', 'Descuento Uniforme', '−B/. 25.50'],
    ]);
    expect(button(el, 'Quitar').getAttribute('aria-label')).toBe(
      'Quitar las horas extra de Ana Batista',
    );
    expect(text(query(el, '.nov-sub'))).toContain(
      'Lleva las horas extra del 1 dic 2026 al 12 dic 2026 (corte).',
    );
    expect(el.querySelector('.limit')).toBeNull();
  });

  it('warns about overtime above the legal limit, without blocking it (#26)', async () => {
    const warning = '4 h extra el 10 dic 2026: la ley permite hasta 3 por día.';
    const { el } = await open(run('borrador', [{ ...OVERTIME, warning }]));
    expect(text(query(el, '.limit'))).toBe(warning);
  });

  it('is read-only in review and after approval (FR-NOV-03)', async () => {
    const review = await open(run('en_revision'));
    expect(text(query(review.el, '.nov-sub'))).toBe(
      'Para cambiarlas, quien aprueba tiene que devolver la planilla a borrador.',
    );
    expect(review.el.textContent).not.toContain('Agregar novedad');
    expect(review.el.textContent).not.toContain('Editar');
    TestBed.resetTestingModule();

    const paid = await open(run('pagada'));
    expect(text(query(paid.el, '.nov-sub'))).toContain(
      'La planilla está pagada: sus novedades ya no cambian.',
    );
    TestBed.resetTestingModule();

    const noPermission = await open(run('borrador', []), false);
    expect(noPermission.el.textContent).not.toContain('Agregar novedad');
    expect(text(query(noPermission.el, '.nov-empty'))).toBe(
      'No hay novedades en este período.',
    );
  });

  it('checks the form before sending, then adds overtime', async () => {
    const { el, dialog, settle, type, submit, answer, changed } = await open(
      run('borrador', []),
    );
    button(el, 'Agregar novedad').click();
    await settle();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(text(query(el, '#nov-workDate-hint'))).toBe(
      'Del 1 dic 2026 al corte, el 12 dic 2026. Las posteriores van en la planilla siguiente.',
    );
    await submit();
    expect(
      [...el.querySelectorAll('pt-field-error')].map((e) => text(e)),
    ).toEqual([
      'Elige el colaborador.',
      'Indica el día de las horas extra.',
      'Escribe las horas, por ejemplo 2.5.',
      'Describe la novedad.',
    ]);
    expect(query(el, '#nov-hours').getAttribute('aria-describedby')).toBe(
      'nov-hours-error',
    );

    await type('#nov-employee', 'e1');
    await type('#nov-workDate', '11/12/2026');
    await type('#nov-overtime', 'nocturna');
    await type('#nov-hours', '3.5');
    await type('#nov-description', '  Cierre de mes ');
    await submit();
    const req = await answer('POST', BASE, {
      data: { id: 'n9', reopened: false, runStatus: 'borrador' },
    });
    expect(req.body).toEqual({
      employeeId: 'e1',
      kind: 'horas_extra',
      workDate: '2026-12-11',
      overtimeKind: 'nocturna',
      hours: '3.5',
      description: 'Cierre de mes',
    });
    expect(changed).toEqual(['Agregamos la novedad.']);
    expect(dialog.hasAttribute('open')).toBe(false);
  });

  it('adds a deduction with an amount, and shows the API field errors', async () => {
    const { el, settle, type, pick, submit, answer, changed } = await open(
      run('borrador', []),
    );
    button(el, 'Agregar novedad').click();
    await settle();
    await type('#nov-employee', 'e2');
    await pick('Descuento');
    expect(el.querySelector('#nov-hours')).toBeNull();
    await type('#nov-amount', 'abc');
    await type('#nov-description', 'Uniforme');
    await submit();
    expect(text(query(el, '#nov-amount-error'))).toBe(
      'Escribe el monto, por ejemplo 125.00.',
    );

    await type('#nov-amount', '1,025.50');
    await submit();
    const req = await answer(
      'POST',
      BASE,
      {
        code: 'VALIDATION_FAILED',
        message: 'Revisa los datos marcados.',
        fields: {
          employeeId:
            'Este colaborador no está en la planilla de este período.',
        },
      },
      400,
    );
    expect(req.body).toMatchObject({ kind: 'descuento', amount: '1025.50' });
    expect(text(query(el, '#nov-employee-error'))).toBe(
      'Este colaborador no está en la planilla de este período.',
    );
    expect(changed).toEqual([]);
  });

  it('adds an exempt bonus, warning that it pays no CSS (#25)', async () => {
    const { el, settle, type, pick, submit, answer, changed } = await open(
      run('borrador', []),
    );
    button(el, 'Agregar novedad').click();
    await settle();
    await pick('Bonificación exenta');
    const amount = query(el, '#nov-amount');
    expect(amount.getAttribute('aria-describedby')).toBe('nov-exempt-hint');
    expect(text(query(el, '#nov-exempt-hint'))).toBe(
      'No paga CSS ni Seguro Educativo, sí ISR. Úsala solo para bonificaciones que tu asesor confirmó que no son salario para la CSS.',
    );
    await pick('Bonificación');
    expect(el.querySelector('#nov-exempt-hint')).toBeNull();

    await pick('Bonificación exenta');
    await type('#nov-employee', 'e1');
    await type('#nov-amount', '200');
    await type('#nov-description', 'Regalo de fin de año');
    await submit();
    const req = await answer('POST', BASE, {
      data: { id: 'n9', reopened: false, runStatus: 'borrador' },
    });
    expect(req.body).toEqual({
      employeeId: 'e1',
      kind: 'bonificacion_exenta',
      amount: '200',
      description: 'Regalo de fin de año',
    });
    expect(changed).toEqual(['Agregamos la novedad.']);
  });

  it('lists an exempt bonus by its kind', async () => {
    const { el } = await open(
      run('borrador', [
        { ...BONUS, kind: 'bonificacion_exenta', description: 'Regalo' },
      ]),
    );
    const cells = [...el.querySelectorAll('tbody td')].slice(0, 3).map(text);
    expect(cells).toEqual([
      'Ana Batista',
      'Bonificación exenta Regalo',
      'B/. 1,250.00',
    ]);
    expect(button(el, 'Quitar').getAttribute('aria-label')).toBe(
      'Quitar la bonificación exenta de Ana Batista',
    );
  });

  it('edits a novedad of a calculated run, warning that it goes back to draft (FR-CIC-05)', async () => {
    const { el, dialog, settle, type, submit, answer, changed } = await open(
      run('calculada'),
    );
    button(el, 'Editar').click();
    await settle();
    expect(text(query(dialog, '.warn'))).toContain(
      'Al guardar vuelve a borrador',
    );
    expect(query<HTMLInputElement>(el, '#nov-hours').value).toBe('2.5');
    expect(query<HTMLSelectElement>(el, '#nov-overtime').value).toBe(
      'mixta_nocturna',
    );
    await type('#nov-hours', '4');
    await submit();
    const req = await answer('PUT', `${BASE}/n1`, {
      data: { id: 'n1', reopened: true, runStatus: 'borrador' },
    });
    expect(req.body).toMatchObject({
      hours: '4',
      overtimeKind: 'mixta_nocturna',
    });
    expect(changed).toEqual([
      'Guardamos los cambios de la novedad. La planilla volvió a borrador: calcúlala otra vez.',
    ]);
  });

  it('records an adjustment of an approved payroll (FR-CIC-11)', async () => {
    const OLD = {
      id: 'r-1',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-15',
    };
    const { el, settle, type, pick, submit, answer } = await open({
      ...run('borrador', []),
      adjustableRuns: [NOV, OLD],
    });
    button(el, 'Agregar novedad').click();
    await settle();
    await pick('Ajuste de otra planilla');
    await submit();
    expect(text(query(el, '#nov-run-error'))).toBe(
      'Elige la planilla que corriges.',
    );
    expect(text(query(el, '#nov-run'))).toContain('2ª quincena de nov');
    expect(text(query(el, '#nov-adjust-hint'))).toContain(
      'Suma a los ingresos',
    );
    await type('#nov-adjust', 'ajuste_descuento_faltante');
    expect(text(query(el, '#nov-adjust-hint'))).toContain('Se descuenta del');
    await type('#nov-adjust', 'ajuste_descuento_de_mas');
    expect(text(query(el, '#nov-adjust-hint'))).toContain('Se devuelve en el');
    await type('#nov-adjust', 'ajuste_salario_de_mas');
    expect(text(query(el, '#nov-adjust-hint'))).toContain('Baja los ingresos');
    await type('#nov-employee', 'e1');
    await type('#nov-run', 'r0');
    await type('#nov-amount', '1,150.00');
    await type('#nov-description', 'Se pagó de más');
    await submit();
    const req = await answer('POST', BASE, {
      data: { id: 'n9', reopened: false, runStatus: 'borrador' },
    });
    expect(req.body).toEqual({
      employeeId: 'e1',
      kind: 'ajuste_salario_de_mas',
      adjustsRunId: 'r0',
      amount: '1150.00',
      description: 'Se pagó de más',
    });
  });

  it('lists an adjustment with the payroll it corrects, and edits it', async () => {
    const { el, settle } = await open({
      ...run('borrador', [
        { ...BONUS, kind: 'ajuste_salario_de_mas', adjusts: NOV },
      ]),
      adjustableRuns: [NOV],
    });
    const row = text(query(el, 'tbody tr'));
    expect(row).toContain('Ajuste: Salario pagado de más');
    expect(row).toContain('Corrige la 2ª quincena de nov');
    expect(row).toContain('−B/. 1,250.00');
    button(el, 'Editar').click();
    await settle();
    expect(query<HTMLSelectElement>(el, '#nov-run').value).toBe('r0');
    expect(query<HTMLSelectElement>(el, '#nov-adjust').value).toBe(
      'ajuste_salario_de_mas',
    );
  });

  it('removes a novedad after confirming, and shows a refusal in the dialog', async () => {
    const { el, dialog, settle, answer, changed } = await open(run('borrador'));
    const remove = [...el.querySelectorAll('button')].filter(
      (b) => b.textContent?.trim() === 'Quitar',
    )[2];
    remove.click();
    await settle();
    expect(text(dialog)).toContain('Se quita el descuento de Luis Castillo.');

    button(dialog, 'Quitar novedad').click();
    await answer(
      'DELETE',
      `${BASE}/n3`,
      {
        code: 'NOVELTIES_LOCKED',
        message: 'La planilla está en revisión.',
      },
      409,
    );
    expect(text(query(dialog, '[role="alert"]'))).toBe(
      'La planilla está en revisión.',
    );

    button(dialog, 'Quitar novedad').click();
    await answer('DELETE', `${BASE}/n3`, {
      data: { id: 'n3', reopened: false, runStatus: 'borrador' },
    });
    expect(changed).toEqual(['Quitamos la novedad.']);
  });
});
