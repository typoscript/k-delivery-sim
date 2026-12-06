/**
 * HTML for the data-heavy modals (barrel re-export over cargoViews, garageViews & reportViews).
 * Pure string builders: ModalUi puts them into its elements, tests can check them without a DOM.
 */

export { cargoHandBanner, cargoSlotCardsHtml, pickupTrayBagsHtml } from './cargoViews';

export {
  repairCostFor,
  repairDiagHtml,
  garageConsumableListHtml,
  garageBikeListHtml,
  garagePaintGridHtml,
  garageUpgradeListHtml,
} from './garageViews';

export {
  weeklyStatementHtml,
  shiftRecapHtml,
  dailyReportHtml,
  settlementPhotoBadge,
  settlementReviewHtml,
  settlementBreakdownHtml,
} from './reportViews';
