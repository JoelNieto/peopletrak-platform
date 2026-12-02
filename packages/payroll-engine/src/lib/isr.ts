import { Dec, type DecLike } from './decimal';
import type { IsrTable } from './legal-tables';

/**
 * Annual income tax for a given annual taxable income, exact (unrounded).
 *
 * 0% up to 11,000; 15% of the excess up to 50,000; 5,850 + 25% of the
 * excess over 50,000 (values come from the table, not from here).
 */
export function annualIsr(annualIncome: DecLike, table: IsrTable): Dec {
  const income = Dec.of(annualIncome);
  if (!income.gt(0)) return Dec.ZERO;
  const bracket = table.brackets.find(
    (b) => income.gt(b.from) && (b.to === null || !income.gt(b.to)),
  );
  if (!bracket) return Dec.ZERO; // income within the first (0%) bracket
  return Dec.of(bracket.fixed).add(
    income.sub(bracket.from).mul(Dec.pct(bracket.rate)),
  );
}

/** Annual income projection used for withholding: monthly salary × projection months. */
export function projectAnnualIncome(
  monthlySalary: DecLike,
  table: IsrTable,
): Dec {
  return Dec.of(monthlySalary).mul(table.projectionMonths);
}

/**
 * Withholding for a payment that is part of the projected annual income
 * (regular salary or a décimo partida): the annual tax is spread in
 * proportion to each payment's share of the projection.
 *
 * For a full quincena with a 13-month projection this is annual tax ÷ 26.
 * Method pending validation with the tax advisor (PRD open question).
 */
export function proportionalWithholding(
  payment: DecLike,
  projection: DecLike,
  table: IsrTable,
): Dec {
  const proj = Dec.of(projection);
  if (!proj.gt(0)) return Dec.ZERO;
  return annualIsr(proj, table).mul(payment).div(proj);
}

/**
 * Withholding for one-off taxable income on top of the projection
 * (overtime, bonuses): the marginal annual tax it adds.
 */
export function marginalWithholding(
  extraIncome: DecLike,
  projection: DecLike,
  table: IsrTable,
): Dec {
  const extra = Dec.of(extraIncome);
  if (!extra.gt(0)) return Dec.ZERO;
  return annualIsr(Dec.of(projection).add(extra), table).sub(
    annualIsr(projection, table),
  );
}
