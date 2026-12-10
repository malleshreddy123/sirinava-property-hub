import React, { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  ChevronDown,
  ChevronUp,
  IndianRupee,
  Percent,
  RotateCcw,
} from 'lucide-react';
import { FlatConfig, PropertyRecord } from '../types/property';
import { getCurrencySymbol } from '../utils/propertyMetrics';

interface MortgageCalculatorProps {
  property: PropertyRecord;
  selectedConfig?: FlatConfig;
  onSelectConfig?: (configId: string) => void;
}

interface AmortizationYearRow {
  year: number;
  openingBalance: number;
  principalPaid: number;
  interestPaid: number;
  closingBalance: number;
}

function formatMoneyFull(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  const symbol = getCurrencySymbol(currency);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return `${symbol}${safe.toLocaleString(locale)}`;
}

function formatMoneyCompact(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  const symbol = getCurrencySymbol(currency);
  if (currency === 'INR') {
    if (safe >= 10000000) {
      return `${symbol}${(safe / 10000000).toFixed(2)} Cr`;
    }
    if (safe >= 100000) {
      return `${symbol}${(safe / 100000).toFixed(2)} L`;
    }
    return `${symbol}${Math.round(safe).toLocaleString('en-IN')}`;
  }
  if (safe >= 1000000) {
    return `${symbol}${(safe / 1000000).toFixed(2)}M`;
  }
  if (safe >= 1000) {
    return `${symbol}${(safe / 1000).toFixed(1)}K`;
  }
  return `${symbol}${Math.round(safe).toLocaleString('en-US')}`;
}

function getDefaultPropertyPrice(
  property: PropertyRecord,
  selectedConfig?: FlatConfig
): number {
  if (selectedConfig) {
    if (selectedConfig.allInclusivePrice > 0) return selectedConfig.allInclusivePrice;
    if (selectedConfig.basePrice > 0) return selectedConfig.basePrice;
  }
  if (property.minPrice > 0) return property.minPrice;
  if (property.maxPrice > 0) return property.maxPrice;
  return property.currency === 'INR' ? 15000000 : 500000;
}

export const MortgageCalculator: React.FC<MortgageCalculatorProps> = ({
  property,
  selectedConfig,
  onSelectConfig,
}) => {
  const currency = property.currency || 'INR';
  const defaultInterestRate = currency === 'INR' ? 8.5 : 6.5;

  const syncedUnitPrice = useMemo(
    () => getDefaultPropertyPrice(property, selectedConfig),
    [property, selectedConfig]
  );

  const [propertyPrice, setPropertyPrice] = useState<number>(syncedUnitPrice);
  const [hasCustomPrice, setHasCustomPrice] = useState<boolean>(false);
  const [downPaymentPct, setDownPaymentPct] = useState<number>(20);
  const [annualRatePct, setAnnualRatePct] = useState<number>(defaultInterestRate);
  const [tenureYears, setTenureYears] = useState<number>(20);
  const [showSchedule, setShowSchedule] = useState<boolean>(false);

  // Sync property price when switching unit or property unless user manually customized price
  useEffect(() => {
    setHasCustomPrice(false);
    setPropertyPrice(syncedUnitPrice);
  }, [property.id, selectedConfig?.id, syncedUnitPrice]);

  useEffect(() => {
    setAnnualRatePct(currency === 'INR' ? 8.5 : 6.5);
  }, [property.id, currency]);

  const calculation = useMemo(() => {
    const safePrice = Math.max(0, Number(propertyPrice) || 0);
    const safeDownPct = Math.min(90, Math.max(0, Number(downPaymentPct) || 0));
    const safeRate = Math.min(25, Math.max(0, Number(annualRatePct) || 0));
    const safeYears = Math.min(35, Math.max(1, Math.round(Number(tenureYears) || 1)));

    const downPaymentAmount = Math.round((safePrice * safeDownPct) / 100);
    const loanPrincipal = Math.max(0, safePrice - downPaymentAmount);
    const totalMonths = safeYears * 12;
    const monthlyRate = safeRate / 12 / 100;

    let monthlyPayment = 0;
    if (loanPrincipal > 0) {
      if (monthlyRate === 0) {
        monthlyPayment = loanPrincipal / totalMonths;
      } else {
        const factor = Math.pow(1 + monthlyRate, totalMonths);
        monthlyPayment = (loanPrincipal * monthlyRate * factor) / (factor - 1);
      }
    }

    const totalPayable = monthlyPayment * totalMonths;
    const totalInterest = Math.max(0, totalPayable - loanPrincipal);
    const principalSharePct =
      totalPayable > 0 ? Math.round((loanPrincipal / totalPayable) * 100) : 100;
    const interestSharePct = 100 - principalSharePct;

    // Build year-by-year amortization schedule
    const schedule: AmortizationYearRow[] = [];
    let balance = loanPrincipal;
    for (let yr = 1; yr <= safeYears; yr += 1) {
      const openingBalance = balance;
      let yearPrincipal = 0;
      let yearInterest = 0;
      for (let m = 0; m < 12; m += 1) {
        if (balance <= 0) break;
        const interestForMonth = balance * monthlyRate;
        const principalForMonth = Math.min(
          balance,
          Math.max(0, monthlyPayment - interestForMonth)
        );
        yearInterest += interestForMonth;
        yearPrincipal += principalForMonth;
        balance = Math.max(0, balance - principalForMonth);
      }
      schedule.push({
        year: yr,
        openingBalance,
        principalPaid: yearPrincipal,
        interestPaid: yearInterest,
        closingBalance: balance,
      });
    }

    return {
      safePrice,
      safeDownPct,
      safeRate,
      safeYears,
      downPaymentAmount,
      loanPrincipal,
      monthlyPayment,
      totalInterest,
      totalPayable,
      principalSharePct,
      interestSharePct,
      schedule,
    };
  }, [propertyPrice, downPaymentPct, annualRatePct, tenureYears]);

  const rateBenchmarks =
    currency === 'INR'
      ? [
          { label: '8.35% PSU Prime', rate: 8.35 },
          { label: '8.50% Market Avg', rate: 8.5 },
          { label: '8.85% Private Bank', rate: 8.85 },
        ]
      : [
          { label: '6.15% Fixed', rate: 6.15 },
          { label: '6.50% Market Avg', rate: 6.5 },
          { label: '6.95% Jumbo', rate: 6.95 },
        ];

  const sliderMaxPrice = Math.max(
    syncedUnitPrice * 2,
    property.maxPrice > 0 ? property.maxPrice * 1.5 : 0,
    currency === 'INR' ? 100000000 : 5000000
  );
  const sliderMinPrice = currency === 'INR' ? 1000000 : 50000;
  const sliderStepPrice = currency === 'INR' ? 100000 : 10000;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h3 className="font-display text-base font-semibold text-slate-950 flex items-center gap-2">
            <Calculator className="w-4 h-4 text-teal-700" />
            Mortgage & Monthly EMI Estimator
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Model monthly repayments using {property.title} unit pricing, prevailing home loan rates, and custom loan tenures.
          </p>
        </div>

        {hasCustomPrice && (
          <button
            type="button"
            onClick={() => {
              setHasCustomPrice(false);
              setPropertyPrice(syncedUnitPrice);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors self-start"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset to Unit Price
          </button>
        )}
      </div>

      {/* Unit Price Quick Selector */}
      {property.flatConfigs.length > 0 && (
        <div>
          <span className="block text-xs font-medium text-slate-600 mb-2">
            Select Unit Configuration Price
          </span>
          <div className="flex flex-wrap gap-2">
            {property.flatConfigs.map((cfg) => {
              const isSelected = selectedConfig?.id === cfg.id && !hasCustomPrice;
              return (
                <button
                  key={cfg.id}
                  type="button"
                  onClick={() => {
                    onSelectConfig?.(cfg.id);
                    const nextPrice = getDefaultPropertyPrice(property, cfg);
                    setHasCustomPrice(false);
                    setPropertyPrice(nextPrice);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    isSelected
                      ? 'bg-teal-700 border-teal-700 text-white'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {cfg.label} · {cfg.priceFormatted}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Split: Inputs (Left) & Monthly Estimate Breakdown (Right) */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* Left Controls */}
        <div className="md:col-span-7 border border-slate-200 rounded-xl p-5 bg-white space-y-5">
          {/* Property Price */}
          <div>
            <div className="flex items-center justify-between gap-3 mb-2">
              <label
                htmlFor="mortgage-price-input"
                className="text-xs font-medium text-slate-700"
              >
                Property Price ({currency})
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono-nums text-slate-500">
                  {formatMoneyCompact(calculation.safePrice, currency)}
                </span>
                <div className="relative">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                    {currency === 'INR' ? (
                      <IndianRupee className="w-3 h-3" />
                    ) : (
                      getCurrencySymbol(currency)
                    )}
                  </span>
                  <input
                    id="mortgage-price-input"
                    type="number"
                    min={0}
                    step={sliderStepPrice}
                    value={propertyPrice}
                    onChange={(e) => {
                      setHasCustomPrice(true);
                      setPropertyPrice(Math.max(0, Number(e.target.value) || 0));
                    }}
                    className="w-36 h-8 pl-7 pr-2.5 text-right text-xs font-mono-nums font-semibold text-slate-950 border border-slate-200 rounded-md focus:outline-none focus:border-teal-700"
                  />
                </div>
              </div>
            </div>
            <input
              type="range"
              aria-label="Property price slider"
              min={sliderMinPrice}
              max={sliderMaxPrice}
              step={sliderStepPrice}
              value={Math.min(sliderMaxPrice, Math.max(sliderMinPrice, propertyPrice))}
              onChange={(e) => {
                setHasCustomPrice(true);
                setPropertyPrice(Number(e.target.value));
              }}
              className="w-full accent-teal-700 cursor-pointer"
            />
          </div>

          {/* Down Payment */}
          <div>
            <div className="flex items-center justify-between gap-3 mb-2">
              <label
                htmlFor="mortgage-downpayment-input"
                className="text-xs font-medium text-slate-700"
              >
                Down Payment
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono-nums text-slate-500">
                  {formatMoneyCompact(calculation.downPaymentAmount, currency)}
                </span>
                <div className="relative">
                  <input
                    id="mortgage-downpayment-input"
                    type="number"
                    min={5}
                    max={90}
                    step={1}
                    value={downPaymentPct}
                    onChange={(e) =>
                      setDownPaymentPct(
                        Math.min(90, Math.max(0, Number(e.target.value) || 0))
                      )
                    }
                    className="w-20 h-8 pl-2.5 pr-6 text-right text-xs font-mono-nums font-semibold text-slate-950 border border-slate-200 rounded-md focus:outline-none focus:border-teal-700"
                  />
                  <Percent className="w-3 h-3 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2" />
                </div>
              </div>
            </div>
            <input
              type="range"
              aria-label="Down payment percentage slider"
              min={10}
              max={80}
              step={5}
              value={Math.min(80, Math.max(10, downPaymentPct))}
              onChange={(e) => setDownPaymentPct(Number(e.target.value))}
              className="w-full accent-teal-700 cursor-pointer"
            />
          </div>

          {/* Interest Rate */}
          <div>
            <div className="flex items-center justify-between gap-3 mb-2">
              <label
                htmlFor="mortgage-rate-input"
                className="text-xs font-medium text-slate-700"
              >
                Interest Rate (p.a.)
              </label>
              <div className="relative">
                <input
                  id="mortgage-rate-input"
                  type="number"
                  min={1}
                  max={20}
                  step={0.05}
                  value={annualRatePct}
                  onChange={(e) =>
                    setAnnualRatePct(
                      Math.min(25, Math.max(0, Number(e.target.value) || 0))
                    )
                  }
                  className="w-24 h-8 pl-2.5 pr-6 text-right text-xs font-mono-nums font-semibold text-slate-950 border border-slate-200 rounded-md focus:outline-none focus:border-teal-700"
                />
                <Percent className="w-3 h-3 text-slate-400 absolute right-2 top-1/2 -translate-y-1/2" />
              </div>
            </div>
            <input
              type="range"
              aria-label="Annual interest rate slider"
              min={5}
              max={14}
              step={0.05}
              value={Math.min(14, Math.max(5, annualRatePct))}
              onChange={(e) => setAnnualRatePct(Number(e.target.value))}
              className="w-full accent-teal-700 cursor-pointer"
            />
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {rateBenchmarks.map((bm) => (
                <button
                  key={bm.label}
                  type="button"
                  onClick={() => setAnnualRatePct(bm.rate)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                    Math.abs(annualRatePct - bm.rate) < 0.01
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {bm.label}
                </button>
              ))}
            </div>
          </div>

          {/* Loan Tenure */}
          <div>
            <div className="flex items-center justify-between gap-3 mb-2">
              <label
                htmlFor="mortgage-tenure-input"
                className="text-xs font-medium text-slate-700"
              >
                Loan Tenure
              </label>
              <span className="font-mono-nums text-xs font-semibold text-slate-950">
                {calculation.safeYears} Years ({calculation.safeYears * 12} months)
              </span>
            </div>
            <input
              id="mortgage-tenure-input"
              type="range"
              aria-label="Loan tenure years slider"
              min={5}
              max={30}
              step={1}
              value={tenureYears}
              onChange={(e) => setTenureYears(Number(e.target.value))}
              className="w-full accent-teal-700 cursor-pointer"
            />
            <div className="flex flex-wrap items-center gap-1.5 mt-2">
              {[10, 15, 20, 25, 30].map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setTenureYears(yr)}
                  className={`px-2.5 py-1 text-[11px] font-mono-nums font-medium rounded-md border transition-colors ${
                    tenureYears === yr
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {yr} Yrs
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Summary Panel */}
        <div className="md:col-span-5 border border-slate-200 rounded-xl p-5 bg-slate-50 space-y-5">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Estimated Monthly Payment (EMI)
            </p>
            <p className="font-mono-nums text-3xl font-bold text-teal-800 mt-1">
              {formatMoneyFull(calculation.monthlyPayment, currency)}
              <span className="text-xs font-normal text-slate-500 ml-1">/ mo</span>
            </p>
            <p className="text-[11px] font-mono-nums text-slate-500 mt-1">
              {calculation.safeRate.toFixed(2)}% p.a. over {calculation.safeYears} years
            </p>
          </div>

          {/* Principal vs Interest Visual Proportion */}
          <div className="space-y-2">
            <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden flex">
              <div
                style={{ width: `${calculation.principalSharePct}%` }}
                className="bg-teal-700 h-full transition-all duration-200"
              />
              <div
                style={{ width: `${calculation.interestSharePct}%` }}
                className="bg-slate-400 h-full transition-all duration-200"
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono-nums">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-teal-700 inline-block" />
                Principal {calculation.principalSharePct}%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-xs bg-slate-400 inline-block" />
                Interest {calculation.interestSharePct}%
              </span>
            </div>
          </div>

          {/* Breakdown Rows */}
          <div className="divide-y divide-slate-200 border-t border-slate-200 text-xs">
            <div className="py-2.5 flex items-center justify-between gap-2">
              <span className="text-slate-600">Loan Amount ({100 - calculation.safeDownPct}%)</span>
              <span className="font-mono-nums font-semibold text-slate-950">
                {formatMoneyCompact(calculation.loanPrincipal, currency)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-2">
              <span className="text-slate-600">Down Payment ({calculation.safeDownPct}%)</span>
              <span className="font-mono-nums font-semibold text-slate-950">
                {formatMoneyCompact(calculation.downPaymentAmount, currency)}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-2">
              <span className="text-slate-600">Total Interest Payable</span>
              <span className="font-mono-nums font-semibold text-slate-950">
                {formatMoneyCompact(calculation.totalInterest, currency)}
              </span>
            </div>
            <div className="pt-2.5 flex items-center justify-between gap-2">
              <span className="font-medium text-slate-900">Total Loan Outflow</span>
              <span className="font-mono-nums font-bold text-slate-950">
                {formatMoneyCompact(calculation.totalPayable, currency)}
              </span>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            Figures exclude statutory stamp duty, registration, and GST schedules listed in the Cost Sheet.
          </p>
        </div>
      </div>

      {/* Expandable Year-by-Year Amortization Schedule */}
      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
        <button
          type="button"
          onClick={() => setShowSchedule((prev) => !prev)}
          className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors"
        >
          <div>
            <span className="text-xs font-semibold text-slate-950">
              Year-by-Year Amortization Schedule
            </span>
            <span className="block text-[11px] text-slate-500">
              Annual principal reduction, interest component, and closing loan balance across {calculation.safeYears} years
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 shrink-0">
            {showSchedule ? (
              <>
                Hide Schedule
                <ChevronUp className="w-4 h-4" />
              </>
            ) : (
              <>
                View Schedule
                <ChevronDown className="w-4 h-4" />
              </>
            )}
          </span>
        </button>

        {showSchedule && (
          <div className="border-t border-slate-200 max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200 sticky top-0">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Year</th>
                  <th className="py-2.5 px-4 font-medium text-right">Opening Balance</th>
                  <th className="py-2.5 px-4 font-medium text-right">Principal Paid</th>
                  <th className="py-2.5 px-4 font-medium text-right">Interest Paid</th>
                  <th className="py-2.5 px-4 font-medium text-right">Closing Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {calculation.schedule.map((row) => (
                  <tr key={row.year} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono-nums font-medium text-slate-900">
                      Year {row.year}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-nums text-slate-600">
                      {formatMoneyCompact(row.openingBalance, currency)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-nums font-medium text-teal-800">
                      {formatMoneyCompact(row.principalPaid, currency)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-nums text-slate-600">
                      {formatMoneyCompact(row.interestPaid, currency)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono-nums font-medium text-slate-900">
                      {formatMoneyCompact(row.closingBalance, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
