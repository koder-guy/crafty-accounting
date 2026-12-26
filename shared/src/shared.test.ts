import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  discountSplit,
  discountSummary,
  parseDiscountAmount,
  splitDiscount,
  addMonthsIso,
  formatDateInput,
  parseDateInput,
  buildMtdPeriodSummary,
  buildSelfAssessmentSummary,
  isNeverAllowable,
  squareFeeCategory,
  squareIncomeCategory,
  type Category,
  SA103S_FORMS,
  sa103sFormFor,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  compareSections,
  comparisonCutoff,
  estimateTax,
  expenseInputSchema,
  formatGBP,
  isDateInTaxYear,
  isValidIsoDate,
  mileageClaims,
  mileageRatesFor,
  mtdEarliestSendDate,
  mtdExpensesToSend,
  mtdPayload,
  mtdQuarters,
  mtdQuarterStatus,
  parseMilesToTenths,
  parsePoundsToPence,
  photoEncodeAttempts,
  photoFilename,
  invoiceFilename,
  filenamePatternProblem,
  EXAMPLE_INVOICE,
  penceToPounds,
  percentChange,
  profitMargin,
  sameDateInTaxYear,
  selfAssessmentDeadline,
  startYearFromLabel,
  taxMonthIndex,
  taxMonths,
  taxPaymentDates,
  taxRatesFor,
  taxYearFromStartYear,
  taxYearStartYearForDate,
  tenthsToMiles,
  shortCategoryName,
  useOfHomeClaim,
  useOfHomeNextBand,
  type BreakdownFlatRate,
} from './index';

describe('tax years', () => {
  it('builds UK tax year dates and MTD labels', () => {
    expect(taxYearFromStartYear(2025)).toEqual({ label: '2025-26', startDate: '2025-04-06', endDate: '2026-04-05' });
    expect(taxYearFromStartYear(1999).label).toBe('1999-00');
    expect(startYearFromLabel('2025-26')).toBe(2025);
    expect(startYearFromLabel('2025-27')).toBeNull();
  });

  it('treats 5 April as the last day and 6 April as the first day', () => {
    expect(taxYearStartYearForDate('2026-04-05')).toBe(2025);
    expect(taxYearStartYearForDate('2026-04-06')).toBe(2026);
    expect(taxYearStartYearForDate('2026-01-01')).toBe(2025);
    const year = taxYearFromStartYear(2025);
    expect(isDateInTaxYear('2025-04-05', year)).toBe(false);
    expect(isDateInTaxYear('2025-04-06', year)).toBe(true);
    expect(isDateInTaxYear('2026-04-05', year)).toBe(true);
    expect(isDateInTaxYear('2026-04-06', year)).toBe(false);
  });

  it('validates ISO dates', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2025-02-29')).toBe(false);
    expect(parseDateInput('8/10/2026')).toBe('2026-10-08');
    expect(parseDateInput('08-10-26')).toBe('2026-10-08');
    expect(parseDateInput('08102026')).toBe('2026-10-08');
    expect(parseDateInput('2026-10-08')).toBe('2026-10-08');
    expect(parseDateInput('31/02/2026')).toBeNull();
    expect(parseDateInput('8/10/2')).toBeNull();
    expect(formatDateInput('2026-10-08')).toBe('08/10/2026');
    expect(formatDateInput('')).toBe('');
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonthsIso('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonthsIso('2026-01-15', -1)).toBe('2025-12-15');
    expect(isValidIsoDate('2025-4-6')).toBe(false);
  });

  it('maps dates to tax months', () => {
    expect(taxMonthIndex('2025-04-06', 2025)).toBe(0);
    expect(taxMonthIndex('2025-05-05', 2025)).toBe(0);
    expect(taxMonthIndex('2025-05-06', 2025)).toBe(1);
    expect(taxMonthIndex('2026-01-05', 2025)).toBe(8);
    expect(taxMonthIndex('2026-04-05', 2025)).toBe(11);
    expect(taxMonthIndex('2026-04-06', 2025)).toBe(-1);
    const months = taxMonths(2025);
    expect(months).toHaveLength(12);
    expect(months[0].range).toBe('6 Apr 2025 – 5 May 2025');
    expect(months[8].range).toBe('6 Dec 2025 – 5 Jan 2026');
    expect(months[11].label).toBe('Mar 26');
  });

  it('gives the Self Assessment deadline', () => {
    expect(selfAssessmentDeadline(2025)).toBe('2027-01-31');
  });
});

describe('money', () => {
  it('parses pounds into pence exactly', () => {
    expect(parsePoundsToPence('12')).toBe(1200);
    expect(parsePoundsToPence('12.5')).toBe(1250);
    expect(parsePoundsToPence('£1,234.56')).toBe(123456);
    expect(parsePoundsToPence('0.29')).toBe(29);
    expect(parsePoundsToPence('1.234')).toBeNull();
    expect(parsePoundsToPence('abc')).toBeNull();
  });

  it('formats pence', () => {
    expect(penceToPounds(123456)).toBe('1234.56');
    expect(penceToPounds(5)).toBe('0.05');
    expect(penceToPounds(-150)).toBe('-1.50');
    expect(formatGBP(51800)).toBe('£518.00');
  });
});

describe('expense schema', () => {
  const base = {
    taxYearId: 1,
    date: '2025-06-01',
    payee: 'Craft Supplies Ltd',
    paymentMethod: 'card',
    lineItems: [
      { description: 'Beads', amountPence: 1000, categoryId: 3 },
      { description: 'Thread', amountPence: 550, categoryId: 3 },
    ],
  };

  it('accepts line items without a total', () => {
    expect(expenseInputSchema.safeParse(base).success).toBe(true);
  });

  it('requires at least one line item', () => {
    expect(expenseInputSchema.safeParse({ ...base, lineItems: [] }).success).toBe(false);
  });
});

describe('MTD quarters', () => {
  it('splits the tax year into standard update periods with deadlines', () => {
    const quarters = mtdQuarters(2025);
    expect(quarters.map((q) => [q.startDate, q.endDate, q.deadline])).toEqual([
      ['2025-04-06', '2025-07-05', '2025-08-07'],
      ['2025-07-06', '2025-10-05', '2025-11-07'],
      ['2025-10-06', '2026-01-05', '2026-02-07'],
      ['2026-01-06', '2026-04-05', '2026-05-07'],
    ]);
  });

  it('works out each quarter’s status', () => {
    const [q1] = mtdQuarters(2025);
    expect(mtdQuarterStatus(q1, '2025-04-05', false)).toBe('upcoming');
    expect(mtdQuarterStatus(q1, '2025-07-05', false)).toBe('open');
    expect(mtdQuarterStatus(q1, '2025-08-07', false)).toBe('due');
    expect(mtdQuarterStatus(q1, '2025-08-08', false)).toBe('overdue');
    expect(mtdQuarterStatus(q1, '2025-08-08', true)).toBe('submitted');
  });

  it('converts a summary to an MTD payload in pounds', () => {
    const summary = buildMtdPeriodSummary(
      [{ hmrcCode: 'turnover', amountPence: 51805 }],
      [{ hmrcCode: 'adminCosts', amountPence: 1001, disallowable: true }],
    );
    const payload = mtdPayload(summary, '2025-04-06', '2025-07-05', 'itemised');
    expect(payload).toMatchObject({
      periodDates: { periodStartDate: '2025-04-06', periodEndDate: '2025-07-05' },
      // HMRC wants every field, zeros included.
      periodIncome: { turnover: 518.05, other: 0 },
      periodExpenses: { adminCosts: 10.01, costOfGoods: 0, otherExpenses: 0 },
      periodDisallowableExpenses: { adminCostsDisallowable: 10.01 },
    });
    expect(Object.keys(payload.periodExpenses)).toHaveLength(15);
    expect(Object.keys(payload.periodDisallowableExpenses!)).toEqual(['adminCostsDisallowable']);
    expect(mtdPayload(buildMtdPeriodSummary([], []), '2025-04-06', '2025-07-05', 'itemised')).not.toHaveProperty('periodDisallowableExpenses');
  });

  it('sends one total for expenses, allowable only', () => {
    const summary = buildMtdPeriodSummary(
      [{ hmrcCode: 'turnover', amountPence: 51805 }],
      [
        { hmrcCode: 'adminCosts', amountPence: 2000, disallowable: false },
        { hmrcCode: 'adminCosts', amountPence: 1001, disallowable: true },
        { hmrcCode: 'businessEntertainmentCosts', amountPence: 500, disallowable: true },
        { hmrcCode: 'depreciation', amountPence: 300, disallowable: true },
      ],
    );
    expect(mtdPayload(summary, '2025-04-06', '2025-07-05', 'consolidated')).toEqual({
      periodDates: { periodStartDate: '2025-04-06', periodEndDate: '2025-07-05' },
      periodIncome: { turnover: 518.05, other: 0 },
      periodExpenses: { consolidatedExpenses: 20 },
    });
    expect(buildSelfAssessmentSummary(summary, '2025-26').totalAllowableExpensesPence).toBe(2000);
  });

  it('goes by category once turnover reaches the VAT registration threshold', () => {
    expect(mtdExpensesToSend('consolidated', 8_999_999)).toBe('consolidated');
    expect(mtdExpensesToSend('consolidated', 9_000_000)).toBe('itemised');
    expect(mtdExpensesToSend('itemised', 100)).toBe('itemised');
  });

  it('knows the first day a quarter can be sent', () => {
    expect(mtdEarliestSendDate({ endDate: '2026-07-05' })).toBe('2026-06-25');
    expect(mtdEarliestSendDate({ endDate: '2027-01-05' })).toBe('2026-12-26');
  });
});

describe('Self Assessment (SA103S) summary', () => {
  const box = (s: ReturnType<typeof buildSelfAssessmentSummary>, n: string) =>
    [...s.incomeBoxes, ...s.expenseBoxes].find((b) => b.box === n)!.amountPence;

  it('puts allowable amounts in the right boxes and works out profit', () => {
    const s = buildSelfAssessmentSummary(
      buildMtdPeriodSummary(
        [
          { hmrcCode: 'turnover', amountPence: 1_200_000 },
          { hmrcCode: 'other', amountPence: 20_000 },
        ],
        [
          { hmrcCode: 'costOfGoods', amountPence: 300_000, disallowable: false },
          { hmrcCode: 'adminCosts', amountPence: 6_000, disallowable: false },
          { hmrcCode: 'adminCosts', amountPence: 4_000, disallowable: true },
          { hmrcCode: 'financeCharges', amountPence: 1_500, disallowable: false },
          { hmrcCode: 'interestOnBankOtherLoans', amountPence: 2_500, disallowable: false },
          { hmrcCode: 'advertisingCosts', amountPence: 5_000, disallowable: false },
          { hmrcCode: 'businessEntertainmentCosts', amountPence: 9_000, disallowable: false },
          { hmrcCode: 'depreciation', amountPence: 7_000, disallowable: false },
        ],
      ),
      '2025-26',
    );
    expect(box(s, '9')).toBe(1_200_000);
    expect(box(s, '10')).toBe(20_000);
    expect(box(s, '11')).toBe(300_000);
    expect(box(s, '17')).toBe(4_000);
    expect(box(s, '18')).toBe(6_000);
    expect(box(s, '19')).toBe(5_000);
    expect(s.totalAllowableExpensesPence).toBe(315_000);
    expect(s.netProfitPence).toBe(905_000);
    expect(s.netLossPence).toBe(0);
    expect(s.disallowable).toEqual([{ hmrcCode: 'adminCosts', amountPence: 4_000 }]);
    expect(s.notAllowable.map((e) => [e.hmrcCode, e.amountPence])).toEqual([
      ['businessEntertainmentCosts', 9_000],
      ['depreciation', 7_000],
    ]);
    expect(s.tradingAllowance.better).toBe('expenses');
  });

  it('reports a loss and recommends the trading allowance when it is better', () => {
    const loss = buildSelfAssessmentSummary(
      buildMtdPeriodSummary([{ hmrcCode: 'turnover', amountPence: 50_000 }], [
        { hmrcCode: 'costOfGoods', amountPence: 80_000, disallowable: false },
      ]),
      '2025-26',
    );
    expect(loss.netLossPence).toBe(30_000);
    expect(loss.tradingAllowance).toMatchObject({ better: 'same', incomeWithinAllowance: true });

    const small = buildSelfAssessmentSummary(
      buildMtdPeriodSummary([{ hmrcCode: 'turnover', amountPence: 300_000 }], [
        { hmrcCode: 'costOfGoods', amountPence: 40_000, disallowable: false },
      ]),
      '2025-26',
    );
    expect(small.tradingAllowance).toMatchObject({
      profitWithExpensesPence: 260_000,
      profitWithAllowancePence: 200_000,
      better: 'allowance',
      incomeWithinAllowance: false,
    });
  });

  it('flags turnover too high for the short form', () => {
    const big = buildSelfAssessmentSummary(buildMtdPeriodSummary([{ hmrcCode: 'turnover', amountPence: 9_000_000 }], []), '2025-26');
    expect(big.turnoverOverShortFormLimit).toBe(true);
  });

  it('uses the trading allowance for the tax year', () => {
    const summary = (label: string) =>
      buildSelfAssessmentSummary(
        buildMtdPeriodSummary([{ hmrcCode: 'turnover', amountPence: 500_000 }], [{ hmrcCode: 'costOfGoods', amountPence: 200_000, disallowable: false }]),
        label,
      ).tradingAllowance;
    expect(summary('2026-27')).toMatchObject({ allowancePence: 100_000, better: 'expenses', profitWithAllowancePence: 400_000 });
    expect(summary('2027-28')).toMatchObject({ allowancePence: 300_000, better: 'allowance', profitWithAllowancePence: 200_000 });
    expect(summary('2027-28').provisional).toBeTruthy();
    expect(summary('2026-27').provisional).toBeUndefined();
  });

  it('uses each year\'s form, and says when it has to assume one', () => {
    expect(sa103sFormFor('2025-26')).toMatchObject({ formLabel: '2025-26', assumed: false });
    expect(sa103sFormFor('2023-24')).toMatchObject({ formLabel: '2024-25', assumed: true });
    const later = buildSelfAssessmentSummary(buildMtdPeriodSummary([], []), '2099-00');
    expect(later.form).toMatchObject({ label: Object.keys(SA103S_FORMS).sort().at(-1), assumed: true });
  });

  it.each(Object.entries(SA103S_FORMS))('puts every category in exactly one box on the %s form', (_label, form) => {
    const codesIn = (boxes: { codes: string[] }[]) => boxes.flatMap((b) => b.codes).sort();
    const income = INCOME_CATEGORIES.map((c) => c.hmrcCode);
    const expenses = EXPENSE_CATEGORIES.filter((c) => !isNeverAllowable(c.hmrcCode)).map((c) => c.hmrcCode);
    expect(codesIn(form.incomeBoxes)).toEqual([...income].sort());
    expect(codesIn(form.expenseBoxes)).toEqual([...expenses].sort());
  });
});

describe('MTD period summary', () => {
  it('includes disallowable amounts in expenses and reports them separately', () => {
    const summary = buildMtdPeriodSummary(
      [
        { hmrcCode: 'turnover', amountPence: 50000 },
        { hmrcCode: 'turnover', amountPence: 1800 },
        { hmrcCode: 'other', amountPence: 200 },
      ],
      [
        { hmrcCode: 'costOfGoods', amountPence: 10000, disallowable: false },
        { hmrcCode: 'adminCosts', amountPence: 3000, disallowable: false },
        { hmrcCode: 'adminCosts', amountPence: 1000, disallowable: true },
      ],
    );
    expect(summary.periodIncome).toEqual({ turnover: 51800, other: 200 });
    expect(summary.periodExpenses).toEqual({ costOfGoods: 10000, adminCosts: 4000 });
    expect(summary.periodDisallowableExpenses).toEqual({ adminCostsDisallowable: 1000 });
    expect(summary.totals).toEqual({
      incomePence: 52000,
      expensesPence: 14000,
      disallowablePence: 1000,
      allowableExpensesPence: 13000,
      netProfitPence: 39000,
    });
  });
});

describe('mileage', () => {
  const trip = (id: number, date: string, vehicle: 'car' | 'motorcycle' | 'bicycle', miles: number) => ({
    id,
    date,
    vehicle,
    distanceTenths: miles * 10,
  });

  it('claims 45p a mile for the first 10,000 car and van miles in date order, then 25p', () => {
    const claims = mileageClaims([
      trip(3, '2025-09-01', 'car', 100),
      trip(1, '2025-05-01', 'car', 9_950),
      trip(2, '2025-06-01', 'car', 100),
    ], '2025-26');
    expect(claims.get(1)).toBe(447_750); // 9,950 × 45p
    expect(claims.get(2)).toBe(50 * 45 + 50 * 25); // splits across the threshold
    expect(claims.get(3)).toBe(100 * 25);
  });

  it('uses the flat rates for motorcycles and bicycles, which do not count towards the car threshold', () => {
    const claims = mileageClaims([trip(1, '2025-05-01', 'motorcycle', 10), trip(2, '2025-05-01', 'bicycle', 10), trip(3, '2025-05-02', 'car', 10)], '2025-26');
    expect([claims.get(1), claims.get(2), claims.get(3)]).toEqual([240, 200, 450]);
    expect(mileageClaims([{ id: 1, date: '2025-05-01', vehicle: 'car', distanceTenths: 235 }], '2025-26').get(1)).toBe(1058); // 23.5 × 45p, rounded
  });

  it('uses the rates for the tax year', () => {
    const claims = (label: string) => mileageClaims([trip(1, '2026-05-01', 'car', 10_000), trip(2, '2026-06-01', 'car', 100)], label);
    expect([claims('2025-26').get(1), claims('2025-26').get(2)]).toEqual([450_000, 2_500]);
    expect([claims('2026-27').get(1), claims('2026-27').get(2)]).toEqual([550_000, 2_500]);
    expect([claims('2027-28').get(1), claims('2027-28').get(2)]).toEqual([550_000, 3_500]);
    expect(mileageRatesFor('2030-31').car.afterPence).toBe(35);
    expect(mileageRatesFor('2020-21').car.firstPence).toBe(45);
  });

  it('reads distances to one decimal place', () => {
    expect(parseMilesToTenths('23.5')).toBe(235);
    expect(parseMilesToTenths('1,200')).toBe(12000);
    expect(parseMilesToTenths('2.25')).toBeNull();
    expect(parseMilesToTenths('0')).toBeNull();
    expect(tenthsToMiles(230)).toBe('23');
    expect(tenthsToMiles(235)).toBe('23.5');
  });
});

describe('tax estimate', () => {
  const pounds = (n: number) => Math.round(n * 100);

  it('works out Income Tax and Class 4 on a basic-rate profit', () => {
    const e = estimateTax({ label: '2025-26', profitPence: pounds(30_000), otherIncomePence: 0 });
    expect(e.incomeTaxPence).toBe(pounds(3_486)); // (30,000 − 12,570) × 20%
    expect(e.class4Pence).toBe(pounds(1_045.8)); // (30,000 − 12,570) × 6%
    expect(e.totalPence).toBe(pounds(4_531.8));
    expect(e.paymentOnAccountPence).toBe(pounds(2_265.9));
    expect(e.ratesAssumed).toBe(false);
  });

  it('uses the higher rates above the basic rate band', () => {
    const e = estimateTax({ label: '2026-27', profitPence: pounds(60_000), otherIncomePence: 0 });
    expect(e.incomeTaxPence).toBe(pounds(37_700 * 0.2 + 9_730 * 0.4));
    expect(e.class4MainPence).toBe(pounds(37_700 * 0.06));
    expect(e.class4UpperPence).toBe(pounds(9_730 * 0.02));
  });

  it('counts only the extra tax the business causes on top of other income', () => {
    const e = estimateTax({ label: '2025-26', profitPence: pounds(10_000), otherIncomePence: pounds(20_000) });
    expect(e.incomeTaxPence).toBe(pounds(2_000)); // all £10,000 at 20%: the salary used the allowance
    expect(e.class4Pence).toBe(0); // Class 4 is on profit alone, which is under the lower limit
    expect(e.paymentOnAccountPence).toBe(pounds(1_000)); // a £2,000 bill is over £1,000
  });

  it('tapers the personal allowance above £100,000', () => {
    const e = estimateTax({ label: '2025-26', profitPence: pounds(110_000), otherIncomePence: 0 });
    expect(e.personalAllowancePence).toBe(pounds(7_570));
    expect(e.incomeTaxPence).toBe(pounds(37_700 * 0.2 + (102_430 - 37_700) * 0.4));
  });

  it('owes nothing on a loss or a small profit, and needs no payments on account under £1,000', () => {
    expect(estimateTax({ label: '2025-26', profitPence: -pounds(500), otherIncomePence: 0 }).totalPence).toBe(0);
    const small = estimateTax({ label: '2025-26', profitPence: pounds(15_000), otherIncomePence: 0 });
    expect(small.totalPence).toBe(pounds(2_430 * 0.26));
    expect(small.paymentOnAccountPence).toBeNull();
  });

  it('assumes the latest known rates for a later year', () => {
    expect(taxRatesFor('2030-31')).toMatchObject({ ratesLabel: '2026-27', assumed: true });
    expect(taxRatesFor('2021-22')).toMatchObject({ ratesLabel: '2022-23', assumed: true });
    expect(taxRatesFor('2023-24')).toMatchObject({ assumed: false, rates: { class4MainRate: 0.09, class4LowerLimitPence: 12_570_00 } });
    expect(taxRatesFor('2022-23')).toMatchObject({
      assumed: false,
      rates: { class4MainRate: 0.0973, class4UpperRate: 0.0273, class4LowerLimitPence: 11_908_00, additionalRateFromPence: 150_000_00 },
    });
    expect(taxPaymentDates(2026)).toEqual({ balancing: '2028-01-31', secondPaymentOnAccount: '2028-07-31' });
  });
});

describe('use of home', () => {
  it('pays the flat rate for the band the month’s hours fall in', () => {
    expect([0, 24, 25, 50, 51, 100, 101, 744].map(useOfHomeClaim)).toEqual([0, 0, 1000, 1000, 1800, 1800, 2600, 2600]);
  });

  it('says how many more hours reach the next band', () => {
    expect(useOfHomeNextBand(15)).toEqual({ hoursToGo: 10, pence: 1000 });
    expect(useOfHomeNextBand(43)).toEqual({ hoursToGo: 8, pence: 1800 });
    expect(useOfHomeNextBand(100)).toEqual({ hoursToGo: 1, pence: 2600 });
    expect(useOfHomeNextBand(101)).toBeNull();
  });

  it('gives each tax month its dates, from the 6th to the 5th', () => {
    const months = taxMonths(2025);
    expect(months[0]).toMatchObject({ name: 'April', startDate: '2025-04-06', endDate: '2025-05-05' });
    expect(months[8]).toMatchObject({ name: 'December', startDate: '2025-12-06', endDate: '2026-01-05' });
    expect(months[11]).toMatchObject({ startDate: '2026-03-06', endDate: '2026-04-05' });
  });
});

describe('photo compression attempts', () => {
  it('starts at 3000 pixels and tries lower quality before a smaller image', () => {
    const attempts = photoEncodeAttempts(6000);
    expect(attempts.slice(0, 4)).toEqual([
      { scale: 0.5, quality: 0.85 },
      { scale: 0.5, quality: 0.7 },
      { scale: 0.5, quality: 0.55 },
      { scale: 2250 / 6000, quality: 0.85 },
    ]);
    expect(attempts.at(-1)).toEqual({ scale: 1000 / 6000, quality: 0.55 });
  });

  it('never enlarges a small photo', () => {
    expect(photoEncodeAttempts(800)).toEqual([
      { scale: 1, quality: 0.85 },
      { scale: 1, quality: 0.7 },
      { scale: 1, quality: 0.55 },
    ]);
  });
});

describe('photo filenames', () => {
  const at = new Date(2026, 9, 30, 14, 5, 9);

  it('names a photo by when it was taken, in local time, with a random part', () => {
    expect(photoFilename({ type: 'image/jpeg', name: 'image.jpg' }, at)).toMatch(/^Photo 2026-10-30 14-05-09 [0-9a-f]{4}\.jpg$/);
  });

  it('takes the extension from the type, then the old name, then assumes JPEG', () => {
    expect(photoFilename({ type: 'image/heic', name: 'image.jpg' }, at)).toMatch(/\.heic$/);
    expect(photoFilename({ type: '', name: 'IMG_0001.HEIC' }, at)).toMatch(/\.heic$/);
    expect(photoFilename({ type: '' }, at)).toMatch(/\.jpg$/);
  });
});

describe('category short names', () => {
  it('shortens standard categories and leaves custom ones alone', () => {
    expect(shortCategoryName('Turnover – takings, fees, sales or money earned')).toBe('Turnover');
    expect(shortCategoryName('Stall fees')).toBe('Stall fees');
  });
});

describe('comparing tax years', () => {
  it('finds the same date in another tax year, across new year and leap years', () => {
    expect(sameDateInTaxYear('2026-10-31', 2025)).toBe('2025-10-31');
    expect(sameDateInTaxYear('2027-01-15', 2023)).toBe('2024-01-15');
    expect(sameDateInTaxYear('2024-02-29', 2024)).toBe('2025-02-28');
    expect(sameDateInTaxYear('2025-02-28', 2023)).toBe('2024-02-28');
  });

  it('stops at the last date recorded, never after today and always inside the year', () => {
    const year = taxYearFromStartYear(2026);
    expect(comparisonCutoff(year, '2026-09-20', '2026-10-31')).toBe('2026-09-20');
    expect(comparisonCutoff(year, '2026-12-01', '2026-10-31')).toBe('2026-10-31');
    expect(comparisonCutoff(year, null, '2026-10-31')).toBe('2026-10-31');
    expect(comparisonCutoff(year, null, '2026-01-01')).toBe('2026-04-06');
    expect(comparisonCutoff(year, null, '2030-01-01')).toBe('2027-04-05');
  });

  it('gives no percentage when there is nothing or a loss to compare with', () => {
    expect(percentChange(120, 100)).toBeCloseTo(0.2);
    expect(percentChange(0, 100)).toBe(-1);
    expect(percentChange(100, 0)).toBeNull();
    expect(percentChange(100, -50)).toBeNull();
    expect(profitMargin(200, 50)).toBe(0.25);
    expect(profitMargin(0, -50)).toBeNull();
  });

  it('lines up categories, including those used in only one year', () => {
    const category = (categoryId: number, name: string, totalPence: number, disallowablePence = 0) => ({
      categoryId,
      name,
      isCustom: false,
      totalPence,
      disallowablePence,
      count: totalPence > 0 ? 1 : 0,
    });
    const group = (hmrcCode: string, standard: ReturnType<typeof category>, custom: ReturnType<typeof category>[] = [], flatRates: BreakdownFlatRate[] = []) => ({
      hmrcCode,
      standard,
      custom,
      flatRates,
      totalPence: [standard, ...custom, ...flatRates].reduce((acc, c) => acc + c.totalPence, 0),
      disallowablePence: [standard, ...custom].reduce((acc, c) => acc + c.disallowablePence, 0),
      count: 1,
    });
    const section = (groups: ReturnType<typeof group>[]) => ({
      totalPence: groups.reduce((acc, g) => acc + g.totalPence, 0),
      disallowablePence: groups.reduce((acc, g) => acc + g.disallowablePence, 0),
      groups,
    });
    const mileage: BreakdownFlatRate = { kind: 'mileage', name: 'Mileage', totalPence: 450, count: 2 };

    const rows = compareSections(
      section([group('adminCosts', category(2, 'Admin', 300, 100), [category(9, 'Stamps', 200)]), group('travel', category(3, 'Travel', 0), [], [mileage])]),
      section([group('adminCosts', category(2, 'Admin', 100)), group('costOfGoods', category(1, 'Goods', 800))]),
    );

    expect(rows.map((r) => [r.show, r.totalsPence])).toEqual([
      ['group:2', [500, 100]],
      ['group:3', [450, 0]],
      ['group:1', [0, 800]],
    ]);
    expect(rows[0].disallowablePence).toEqual([100, 0]);
    expect(rows[0].children.map((c) => [c.show, c.totalsPence, c.note])).toEqual([
      ['cat:9', [200, 0], undefined],
      ['cat:2', [300, 100], 'not in a custom category'],
    ]);
    // Only the flat rate was used in this category, so there's no "recorded in Expenses" row.
    expect(rows[1].children.map((c) => c.show)).toEqual(['flat:mileage']);
    expect(rows[2].children).toEqual([]);
  });
});

describe('invoice filenames', () => {
  it('names a read invoice by date, payee, invoice number and amount', () => {
    expect(
      invoiceFilename({ date: '2025-07-24', payee: 'Amazon', invoiceNumber: 'DS-AEU-INV-GB-2025-394494656', amountPence: 3133 }, '.pdf'),
    ).toBe('2025-07-24_Amazon_DS-AEU-INV-GB-2025-394494656_£31.33.pdf');
    expect(invoiceFilename({ date: '2025-07-24', payee: 'Bead World Ltd', invoiceNumber: '', amountPence: 123456 }, '.JPG')).toBe(
      '2025-07-24_Bead World Ltd_£1234.56.jpg',
    );
  });

  it('keeps the name safe to store, and gives up when the invoice shows nothing', () => {
    expect(invoiceFilename({ date: null, payee: ' A/B: "Crafts"\n ', invoiceNumber: '../INV 7', amountPence: null }, '.pdf')).toBe(
      'A-B- -Crafts-_.-INV 7.pdf',
    );
    expect(invoiceFilename({ date: null, payee: '', invoiceNumber: '', amountPence: 0 }, '.pdf')).toBeNull();
    expect(invoiceFilename({ date: '2025-07-24', payee: 'x'.repeat(300), invoiceNumber: 'y'.repeat(300), amountPence: 1 }, '.pdf')!.length).toBeLessThanOrEqual(200);
  });

  it('follows a chosen pattern, leaving out fields not read with the text before them', () => {
    const pattern = 'Receipt {year}-{month} {payee} ({payment}) #{order} {category} - {description} £{amount}';
    expect(invoiceFilename(EXAMPLE_INVOICE, '.PDF', pattern)).toBe(
      'Receipt 2025-07 Amazon (Card) #205-1234567-7654321 Cost of goods - Glass seed beads, 500g £31.33.pdf',
    );
    const sparse = { date: null, payee: 'Bead World', invoiceNumber: '', amountPence: 1200 };
    expect(invoiceFilename(sparse, '.pdf', pattern)).toBe('Receipt Bead World £12.00.pdf');
    expect(invoiceFilename(sparse, '.pdf', '{date}_{invoice}_£{amount}')).toBe('£12.00.pdf');
    expect(invoiceFilename({ ...sparse, amountPence: null }, '.pdf', '{date}_{invoice}_£{amount}')).toBeNull();
    expect(invoiceFilename(EXAMPLE_INVOICE, '.pdf', '{day}.{month}.{year} {payee}')).toBe('24.07.2025 Amazon.pdf');
    // One that can't be used falls back to the default.
    expect(invoiceFilename(EXAMPLE_INVOICE, '.pdf', '{nope}')).toBe('2025-07-24_Amazon_INV-1042_£31.33.pdf');
  });

  it('checks a pattern', () => {
    expect(filenamePatternProblem('{date}_{payee}_{invoice}_£{amount}')).toBeNull();
    expect(filenamePatternProblem('  ')).toMatch(/Enter/);
    expect(filenamePatternProblem('invoice')).toMatch(/at least one field/);
    expect(filenamePatternProblem('{date}_{total}')).toMatch(/\{total\} isn't/);
    expect(filenamePatternProblem('{date')).toMatch(/both its braces/);
    expect(filenamePatternProblem('{year}/{payee}')).toMatch(/can't contain/);
    expect(filenamePatternProblem(`{date}${'x'.repeat(200)}`)).toMatch(/under 200/);
  });
});

describe('squareFeeCategory', () => {
  let nextId = 100;
  const custom = (name: string, hmrcCode = 'financeCharges', type: Category['type'] = 'EXPENSE'): Category => ({ id: nextId++, type, name, hmrcCode, isCustom: true, usageCount: 0 });
  const standard: Category = { id: 1, type: 'EXPENSE', name: 'Bank, credit card and other financial charges', hmrcCode: 'financeCharges', isCustom: false, usageCount: 0 };
  const pick = (...categories: Category[]) => squareFeeCategory([standard, ...categories])?.name ?? null;

  it('picks a custom category named for Square’s fees', () => {
    expect(pick(custom('Market pitch fees', 'otherExpenses'), custom('Square processing fees'))).toBe('Square processing fees');
    expect(pick(custom('Square fees'))).toBe('Square fees');
    expect(pick(custom('SQUARE charges', 'otherExpenses'))).toBe('SQUARE charges');
  });

  it('prefers Square by name over card fees in general', () => {
    expect(pick(custom('Card fees'), custom('Square fees'))).toBe('Square fees');
    expect(pick(custom('Card fees'), custom('Pitch fees', 'otherExpenses'))).toBe('Card fees');
    expect(pick(custom('Payment processing fees'))).toBe('Payment processing fees');
  });

  it('leaves out names that aren’t about fees, income and never-allowable categories', () => {
    expect(pick(custom('Square card reader', 'adminCosts'))).toBeNull();
    expect(pick(custom('Square fees', 'turnover', 'INCOME'))).toBeNull();
    expect(pick(custom('Square fees', 'businessEntertainmentCosts'))).toBeNull();
    expect(pick(custom('Pitch fees', 'otherExpenses'))).toBeNull();
    expect(pick()).toBeNull();
  });
});

describe('squareIncomeCategory', () => {
  let nextId = 200;
  const custom = (name: string, type: Category['type'] = 'INCOME', hmrcCode = 'turnover'): Category => ({ id: nextId++, type, name, hmrcCode, isCustom: true, usageCount: 0 });
  const standard: Category = { id: 1, type: 'INCOME', name: 'Turnover – takings, fees, sales or money earned', hmrcCode: 'turnover', isCustom: false, usageCount: 0 };
  const pick = (...categories: Category[]) => squareIncomeCategory([standard, ...categories])?.name ?? null;

  it('picks a custom income category named for Square, else for card sales', () => {
    expect(pick(custom('Market sales'), custom('Square sales'))).toBe('Square sales');
    expect(pick(custom('Card sales'), custom('Square takings'))).toBe('Square takings');
    expect(pick(custom('Card payments'))).toBe('Card payments');
    expect(pick(custom('Card sales', 'INCOME', 'other'))).toBe('Card sales');
  });

  it('leaves out other names and expense categories', () => {
    expect(pick(custom('Market sales'), custom('Cash takings'))).toBeNull();
    expect(pick(custom('Square fees', 'EXPENSE', 'financeCharges'))).toBeNull();
    expect(pick(custom('Gift cards'))).toBeNull();
    expect(pick()).toBeNull();
  });
});

describe('discounts', () => {
  const items = [
    { amountPence: 3000, categoryId: 1, disallowable: false },
    { amountPence: 1000, categoryId: 2, disallowable: false },
    { amountPence: 1, categoryId: 3, disallowable: false },
  ];

  it('splits a discount in proportion, in pence that add up', () => {
    const shares = splitDiscount(items, 400);
    expect(shares.reduce((acc, s) => acc + s.amountPence, 0)).toBe(400);
    expect(shares.map((s) => [s.categoryId, s.amountPence])).toEqual([
      [1, 300],
      [2, 100],
    ]);
    expect(splitDiscount(items.slice(0, 2), 333).map((s) => s.amountPence)).toEqual([250, 83]);
  });

  it('offers to split a discount once, and only across items with something left to take it off', () => {
    const lines = items.slice(0, 2).map((i) => ({ ...i, description: 'Item' }));
    const promotion = { description: 'Promotion', amountPence: -400, categoryId: 1, disallowable: false };
    const parts = discountSplit(promotion, lines);
    expect(parts.map((s) => [s.categoryId, s.amountPence])).toEqual([[1, 300], [2, 100]]);

    // Neither part can be split again; without the other part, it can.
    const [a, b] = parts.map((s) => ({ ...promotion, categoryId: s.categoryId, amountPence: -s.amountPence }));
    expect(discountSplit(a!, [...lines, b!])).toEqual([]);
    expect(discountSplit(b!, [...lines, a!])).toEqual([]);
    expect(discountSplit(a!, lines)).toHaveLength(2);
    // Another discount doesn't stop it, unless it leaves only one category to take it off.
    expect(discountSplit(promotion, [...lines, { ...promotion, description: 'Voucher', categoryId: 2, amountPence: -200 }])).toHaveLength(2);
    expect(discountSplit(promotion, [...lines, { ...promotion, description: 'Free delivery', categoryId: 2, amountPence: -1000 }])).toEqual([]);
    expect(discountSplit(promotion, lines.slice(0, 1))).toEqual([]);
    // Not in a category yet.
    expect(discountSplit({ ...promotion, categoryId: null }, lines)).toHaveLength(2);
  });

  it('reads an amount or a percentage of the items', () => {
    expect(parseDiscountAmount('4.00', 0)).toBe(400);
    expect(parseDiscountAmount('-£4', 0)).toBe(400);
    expect(parseDiscountAmount('10%', 2345)).toBe(235);
    expect(parseDiscountAmount('10%', 0)).toBeNull();
    expect(parseDiscountAmount('150%', 1000)).toBeNull();
    expect(parseDiscountAmount('0', 1000)).toBeNull();
  });

  it('summarises each discount against its category', () => {
    const summary = discountSummary([
      { description: 'Postage', amountPence: 399, categoryId: 2, disallowable: false },
      { description: 'Free delivery', amountPence: -399, categoryId: 2, disallowable: false },
    ]);
    expect(summary).toEqual([{ description: 'Free delivery', amountPence: 399, categoryId: 2, disallowable: false, beforePence: 399, afterPence: 0 }]);
  });
});
