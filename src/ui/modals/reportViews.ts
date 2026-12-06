/** HTML builders for daily/weekly statements, clock-out recaps & delivery settlement receipts */
import {
  ClockOutResult,
  DailyFinanceLedger,
  DeliveryInstruction,
  SettlementResult,
} from '../../delivery/DeliveryManager';
import { CustomerReview } from '../../delivery/RiderCareer';
import type { WeekSummary } from '../../delivery/careerHistory';
import { WeekGoalStatus, weekGoalProgressText } from '../../delivery/weeklyGoals';
import { LineTone, ledgerExpenseLines, ledgerIncomeLines, lineValue, settlementLines } from '../receiptLines';

/** Weekly statement (every 7th day): totals, best day, a bar per day and the week's achievements */
export function weeklyStatementHtml(w: WeekSummary, goals: readonly WeekGoalStatus[] = [], bonus = 0): string {
  const won = (n: number) => `${n < 0 ? '-' : ''}₩${Math.abs(n).toLocaleString()}`;
  const maxAbs = Math.max(1, ...w.days.map((d) => Math.abs(d.net)));
  const bars = [];
  for (let day = w.firstDay; day <= w.lastDay; day++) {
    const d = w.days.find((x) => x.day === day);
    const h = d ? Math.max(4, Math.round((Math.abs(d.net) / maxAbs) * 100)) : 0;
    bars.push(
      `<div class="week-bar-col" title="${day}일차 ${d ? won(d.net) : '쉰 날'}"><div class="week-bar ${d && d.net < 0 ? 'neg' : ''} ${d === w.bestDay ? 'best' : ''}" style="height:${h}%"></div><span>${day}</span></div>`,
    );
  }
  const ach =
    w.achievements.length > 0
      ? w.achievements.map((a) => `<span class="recap-ach">${a.icon} ${a.title}</span>`).join('')
      : '<span class="recap-none">이번 주 새 업적 없음</span>';
  return `
      <div class="rep-section weekly-statement">
        <div class="rep-sec-title">📆 ${w.week}주차 주간 정산 (${w.firstDay}~${w.lastDay}일차)</div>
        <div class="week-chart">${bars.join('')}</div>
        <div class="rep-line"><span>주간 순수익 (${w.days.length}일 근무)</span><span class="${w.net < 0 ? 'neg' : ''}">${won(w.net)}</span></div>
        <div class="rep-line"><span>주간 배달</span><span>${w.deliveries}건</span></div>
        <div class="rep-line"><span>수입 / 지출</span><span>${won(w.income)} / ${won(-w.expenses)}</span></div>
        <div class="rep-line"><span>💰 가장 많이 번 날</span><span>${w.bestDay ? `${w.bestDay.day}일차 ${won(w.bestDay.net)}` : '-'}</span></div>
        <div class="rep-line"><span>⭐ 평균 별점 · 🛡️ 무사고</span><span>${w.avgStars !== null ? `★ ${w.avgStars.toFixed(1)}` : '★ -'} · ${w.safeDays}일</span></div>
        ${goals
          .map(
            (g) =>
              `<div class="rep-line ${g.met ? 'inc' : ''}"><span>${g.met ? '✅' : '⬜'} ${g.icon} ${g.title}<small class="rep-progress">${weekGoalProgressText(g)}</small></span><span>${g.met ? `+₩${g.bonus.toLocaleString()}` : '미달성'}</span></div>`,
          )
          .join('')}
        ${goals.length > 0 ? `<div class="rep-line sub ${bonus > 0 ? 'inc' : ''}"><span>📆 주간 목표 보너스 (지갑 반영)</span><span>+₩${bonus.toLocaleString()}</span></div>` : ''}
        <div class="recap-ach-row"><span class="recap-ach-label">🏆 이번 주 업적</span>${ach}</div>
      </div>`;
}

/** Clock-out recap: net profit vs the previous day, accident-free streak, achievements of the day */
export function shiftRecapHtml(r: ClockOutResult): string {
  const net = r.ledger.netProfit;
  const won = (n: number) => `₩${Math.abs(n).toLocaleString()}`;
  let compare = '<span>첫 근무일 기록이에요</span>';
  if (r.recap.previous) {
    const diff = net - r.recap.previous.net;
    const dir = diff > 0 ? 'up' : diff < 0 ? 'down' : 'same';
    const arrow = diff > 0 ? '▲' : diff < 0 ? '▼' : '=';
    compare = `<span>${r.recap.previous.day}일차 ${won(r.recap.previous.net)} 대비</span><b class="recap-diff ${dir}">${arrow} ${won(diff)}</b>`;
  }
  const streak = r.recap.safeStreak;
  const achHtml =
    r.recap.achievementsToday.length > 0
      ? r.recap.achievementsToday.map((a) => `<span class="recap-ach">${a.icon} ${a.title}</span>`).join('')
      : '<span class="recap-none">오늘은 새 업적이 없어요</span>';
  const next = r.recap.next;
  const nextHtml = next
    ? `<div class="rep-line"><span>🎯 다음 업적: ${next.icon} ${next.title} (${next.desc})</span><span>${
        next.target >= 1000 ? `${Math.round((next.current / next.target) * 100)}%` : `${next.current}/${next.target}`
      }</span></div>`
    : '';
  return `
      <div class="rep-section shift-recap">
        <div class="rep-sec-title">📊 ${r.day}일차 기록</div>
        <div class="rep-line"><span>📈 순수익</span><span class="recap-compare">${compare}</span></div>
        <div class="rep-line"><span>🛡️ 무사고 연속</span><span>${streak > 0 ? `${streak}일째` : '오늘 끊겼어요 (3건 이상 · 보행자 사고 0건)'}</span></div>
        <div class="recap-ach-row"><span class="recap-ach-label">🏆 오늘 달성한 업적</span>${achHtml}</div>
        ${nextHtml}
      </div>`;
}

/** Daily statement body; with `clockOut` it also lists the day's goals */
export function dailyReportHtml(ledger: DailyFinanceLedger, clockOut?: ClockOutResult): string {
  const goalsHtml = clockOut
    ? `<div class="rep-section">
        <div class="rep-sec-title">📅 ${clockOut.day}일차 목표</div>
        ${clockOut.goals
          .map(
            (g) =>
              `<div class="rep-line ${g.claimed ? 'inc' : ''}"><span>${g.claimed ? '✅' : '⬜'} ${g.icon} ${g.title}</span><span>${g.claimed ? `+₩${g.bonus.toLocaleString()}` : '미달성'}</span></div>`,
          )
          .join('')}
      </div>`
    : '';
  const fmt = (n: number) => `₩${Math.abs(n).toLocaleString()}`;
  const netText = `${ledger.netProfit < 0 ? '-' : '+'}${fmt(ledger.netProfit)}`;
  return `
      <div class="rep-hero">
        <div>
          <div class="rep-hero-label">오늘 최종 순수익 (${ledger.completedCount}건 완료)</div>
          <div class="rep-hero-val ${ledger.netProfit < 0 ? 'neg' : ''}">${netText}</div>
        </div>
        <div style="text-align:right;font-size:11.5px;color:#cbd5e1">
          <div>총 수입 <b style="color:#4ade80">+${fmt(ledger.grossIncome)}</b></div>
          <div>총 지출 <b style="color:#f87171">-${fmt(ledger.totalExpenses)}</b></div>
        </div>
      </div>

      <div class="rep-section">
        <div class="rep-sec-title">💰 배달 수입 명세</div>
        ${ledgerIncomeLines(ledger).map((l) => `<div class="rep-line inc"><span>${l.label}</span><span>${lineValue(l)}</span></div>`).join('')}
        <div class="rep-line sub inc"><span>총 수입 소계</span><span>+${fmt(ledger.grossIncome)}</span></div>
      </div>

      <div class="rep-section">
        <div class="rep-sec-title">🧾 차감 및 운영 지출 명세</div>
        ${ledgerExpenseLines(ledger).map((l) => `<div class="rep-line exp"><span>${l.label}</span><span>${lineValue(l)}</span></div>`).join('')}
        <div class="rep-line sub exp"><span>총 차감/지출 소계</span><span>-${fmt(ledger.totalExpenses)}</span></div>
      </div>
      ${goalsHtml}
      ${clockOut ? shiftRecapHtml(clockOut) : ''}
      ${clockOut?.recap.week ? weeklyStatementHtml(clockOut.recap.week, clockOut.recap.weekGoals ?? [], clockOut.recap.weeklyBonus) : ''}
      <div class="rep-section">
        <div class="rep-line inc"><span>💼 누적 영구 저장 지갑 잔고 (${ledger.riderTier.icon} 누적 ${ledger.lifetimeCompleted}건)</span><span>₩${ledger.walletBalance.toLocaleString()}</span></div>
      </div>
    `;
}

/** Settlement popup row classes by line tone */
const SETTLEMENT_ROW_CLASS: Record<LineTone, string> = { income: 'tip', rain: 'rain-bonus', expense: 'warn', warn: 'warn', info: '' };

export function settlementPhotoBadge(instruction: DeliveryInstruction): string {
  return instruction === 'MEET_FACE'
    ? '✓ 고객 직접 대면 전달 완료'
    : instruction === 'KNOCK_DOOR'
      ? '✓ 노크 후 문 앞 전달 완료'
      : instruction === 'QUIET_DOOR'
        ? '✓ 무음 배려 배달 완료 (+₩500)'
        : '✓ 문 앞 배달 인증 완료';
}

export function settlementReviewHtml(review: CustomerReview): string {
  const stars = '★'.repeat(review.stars) + '☆'.repeat(5 - review.stars);
  return `
      <div class="settlement-review-box">
        <div class="st-rev-hdr">
          <span>💬 방금 도착한 고객 리뷰</span>
          <span class="st-rev-stars">${stars} (${review.stars}.0)</span>
        </div>
        <div class="st-rev-comment">"${review.comment}"</div>
        <div class="st-rev-tags">${review.tags.map((t) => `<span class="st-rev-tag">${t}</span>`).join('')}</div>
      </div>
    `;
}

/** Pay lines + the customer's review */
export function settlementBreakdownHtml(result: SettlementResult): string {
  return `
      ${settlementLines(result)
        .map((l) => `<div class="st-row ${SETTLEMENT_ROW_CLASS[l.tone]}"><span>${l.label}</span><span>${lineValue(l)}</span></div>`)
        .join('')}
      ${settlementReviewHtml(result.review)}
    `;
}
