// Labels for the shop-visit form. Keep in step with packages/shared/src/enums.ts.

export const PURPOSES: Record<string, string> = {
  NEW_LEAD: 'New lead / introduction',
  FOLLOW_UP: 'Follow-up',
  ORDER_COLLECTION: 'Order collection',
  PAYMENT_COLLECTION: 'Payment collection',
  PRODUCT_DEMO: 'Product demo',
  SERVICE_COMPLAINT: 'Service / complaint',
  OTHER: 'Other',
};

export const RESULTS: Record<string, string> = {
  INTERESTED: 'Interested',
  NOT_INTERESTED: 'Not interested',
  OWNER_NOT_AVAILABLE: 'Owner not available',
  CALL_SCHEDULED: 'Call scheduled',
  ORDER_RECEIVED: 'Order received',
  SHOP_CLOSED: 'Shop closed',
  OTHER: 'Other',
};

/** Visits saved before businesses existed used these outcomes. */
const OLD_OUTCOMES: Record<string, string> = { FOLLOW_UP: 'Follow-up', ORDER: 'Order', INTERESTED: 'Interested', NOT_INTERESTED: 'Not interested', OTHER: 'Other' };

export type Tone = 'neutral' | 'accent' | 'warn' | 'crit' | 'good';
export const RESULT_TONE: Record<string, Tone> = {
  ORDER_RECEIVED: 'good', ORDER: 'good', INTERESTED: 'accent', CALL_SCHEDULED: 'accent', FOLLOW_UP: 'accent',
  OWNER_NOT_AVAILABLE: 'warn', SHOP_CLOSED: 'warn', NOT_INTERESTED: 'neutral', OTHER: 'neutral',
};

export const resultLabel = (result: string | null, outcome?: string | null) => (result ? RESULTS[result] ?? result : outcome ? OLD_OUTCOMES[outcome] ?? outcome : null);
export const purposeLabel = (p: string | null) => (p ? PURPOSES[p] ?? p : null);

export const SOURCE_LABEL: Record<string, string> = { EXCEL: 'Excel', APP: 'App', DASHBOARD: 'Dashboard' };
