import api from '../../shared/lib/axios';

export interface PriceRule {
  priceId: number;
  dayType: 'WEEKDAY' | 'WEEKEND' | 'HOLIDAY' | string;
  startTime: string;
  endTime: string;
  price: number;
}

export interface ScheduleFacility {
  facilityId: number;
  facilityName: string;
  address: string;
  status: string;
}

export interface ScheduleCourt {
  courtId: number;
  facilityId?: number | null;
  facilityName?: string;
  courtName: string;
  sportId: number;
  sportName: string;
  address: string;
  status: string;
  prices: PriceRule[];
}

export interface ScheduleBooking {
  bookingId: number;
  courtId: number;
  facilityId?: number | null;
  facilityName?: string;
  courtName: string;
  sportId: number;
  sportName: string;
  userId: number | null;
  customerId?: number | null;
  matchId: number | null;
  playerName: string;
  playerPhone: string;
  playerEmail: string;
  reputationScore: number;
  bookingDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  totalPrice: number;
  depositAmount: number;
  status:
    | 'HOLD'
    | 'PENDING'
    | 'CONFIRMED'
    | 'CHECKED-IN'
    | 'PLAYING'
    | 'COMPLETED'
    | 'CANCELLED'
    | 'NO-SHOW'
    | 'EXPIRED';
  holdSecondsRemaining?: number | null;
  createdAt: string;
}

export interface ScheduleMaintenance {
  maintenanceId: number;
  courtId: number;
  courtName: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  startDateTime: string;
  endDateTime: string;
  reason: string;
}

export interface ScheduleResponse {
  startDate: string;
  endDate: string;
  facilities?: ScheduleFacility[];
  sports: { sportId: number; sportName: string }[];
  courts: ScheduleCourt[];
  bookings: ScheduleBooking[];
  maintenances: ScheduleMaintenance[];
}

export interface CreateWalkInBookingPayload {
  courtId: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
  totalPrice?: number;
  depositAmount?: number;
  status?: string;
  paymentMethod?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
}

export interface CreateMaintenancePayload {
  courtId: number;
  date: string;
  startTime: string;
  endTime: string;
  reason: string;
}

// ============================================================================
// SPRINT 3 INTERFACES: AVAILABILITY, QUOTE, SANDBOX PAYMENT, VIETQR & HISTORY
// ============================================================================

export interface OpenOpponentMatchSlot {
  matchId: number;
  bookingId: number | null;
  title: string;
  matchType: 'FIND_OPPONENT' | string;
  status: string;
  hostId: number;
  hostName: string;
  hostReputation: number;
  teamName: string;
  sportName: string;
  level: string;
  costSplitType: string;
  totalCourtCost: number;
  estimatedCostPerPerson: number;
  currentPlayers: number;
  maxPlayers: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
}

export interface CourtAvailabilityResponse {
  courtId: number;
  courtName: string;
  facilityId: number | null;
  facilityName: string;
  facilityAddress: string;
  sportId: number;
  sportName: string;
  status: string;
  basePricePerHour: number;
  date: string;
  prices: PriceRule[];
  bookedSlots: {
    bookingId: number;
    matchId?: number | null;
    startTime: string;
    endTime: string;
    status: string;
  }[];
  openOpponentMatches?: OpenOpponentMatchSlot[];
  maintenanceSlots: {
    maintenanceId: number;
    startTime: string;
    endTime: string;
    reason: string;
  }[];
}

export interface SlotBreakdownItem {
  slot: string;
  hourlyRate: number;
  slotPrice: number;
  isPeak: boolean;
}

export interface BookingQuoteResponse {
  courtId: number;
  courtName: string;
  facilityId?: number | null;
  facilityName: string;
  sportName: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  durationHours: number;
  dayType: 'WEEKDAY' | 'WEEKEND' | 'HOLIDAY' | string;
  isHoliday: boolean;
  totalPrice: number;
  depositRate?: number;
  depositSuggested: number;
  slotBreakdown?: SlotBreakdownItem[];
  courtStatus?: string;
  isAvailable: boolean;
  conflictReason: string | null;
}

export interface CartQuoteItemResponse extends BookingQuoteResponse {
  cartIndex: number;
  cartItemId: string;
}

export interface BookingCartQuoteResponse {
  totalItems: number;
  availableCount: number;
  conflictCount: number;
  allAvailable: boolean;
  totalDurationHours: number;
  totalCartPrice: number;
  totalAvailablePrice: number;
  totalDepositSuggested: number;
  items: CartQuoteItemResponse[];
}

export interface VietQrPayload {
  provider: string;
  bankId: string;
  bankBin: string;
  bankName: string;
  accountNo: string;
  accountName: string;
  amount: number;
  transferContent: string;
  orderCode: string;
  courtName?: string;
  qrImageUrl: string;
  expiresInSeconds: number;
  instructions: string[];
}

export interface WebhookSignedPayload {
  orderCode: string;
  bookingId: number;
  amount: number;
  paymentMethod: string;
  resultCode: string;
  gatewayTransId: string;
  message: string;
  signature: string;
}

export interface PaymentSessionResponse {
  transactionId: number;
  orderCode: string;
  bookingId: number;
  courtName: string;
  facilityName?: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  totalPrice: number;
  depositRate?: number;
  expectedDeposit?: number;
  isRemainingPayment?: boolean;
  alreadyPaid: number;
  amount: number;
  remainingAfterPay: number;
  paymentType: 'FULL_PAYMENT' | 'DEPOSIT' | 'REMAINING_PAYMENT';
  paymentMethod: 'VNPAY' | 'MOMO' | 'VIETQR' | 'BANK_TRANSFER' | 'CASH';
  status: string;
  holdSecondsRemaining: number | null;
  sandboxGateway: {
    provider: string;
    terminalCode: string;
    checkoutUrl: string;
    webhookEndpoint: string;
    webhookPayloads: {
      success: WebhookSignedPayload;
      failed: WebhookSignedPayload;
    };
  };
  vietQrFallback: VietQrPayload;
}

export interface BookingTransactionItem {
  transaction_id: number;
  booking_id: number;
  amount: number;
  transaction_type: 'DEPOSIT' | 'FULL_PAYMENT' | 'REFUND' | string;
  payment_method: 'VNPAY' | 'MOMO' | 'VIETQR' | 'BANK_TRANSFER' | 'CASH' | string;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'CANCELLED' | string;
  order_code: string;
  gateway_trans_id?: string | null;
  note?: string | null;
  created_at: string;
}

export interface PlayerBookingItem {
  booking_id: number;
  court_id: number;
  user_id: number | null;
  customer_id: number | null;
  booking_date: string;
  start_time: string;
  end_time: string;
  total_price: number;
  deposit_amount: number;
  deposit_rate?: number;
  expected_deposit?: number;
  paid_amount: number;
  refunded_amount: number;
  remaining_amount: number;
  status:
    | 'HOLD'
    | 'PENDING'
    | 'CONFIRMED'
    | 'CHECKED-IN'
    | 'PLAYING'
    | 'COMPLETED'
    | 'CANCELLED'
    | 'NO-SHOW'
    | 'EXPIRED';
  hold_seconds_remaining?: number | null;
  hold_expires_at?: string | null;
  payment_status: 'UNPAID' | 'DEPOSIT_PAID' | 'PAID' | 'REFUNDED' | 'PARTIAL_REFUND' | string;
  payment_method?: string | null;
  cancel_reason?: string | null;
  cancelled_at?: string | null;
  refund_amount?: number;
  created_at: string;
  court_name: string;
  court_address?: string;
  court_images?: string | null;
  facility_id?: number | null;
  facility_name?: string;
  facility_address?: string;
  facility_phone?: string;
  sport_id?: number;
  sport_name?: string;
  transactions: BookingTransactionItem[];
}

export async function fetchScheduleApi(params: {
  startDate: string;
  endDate: string;
  facilityId?: string;
  courtId?: string;
  sportId?: string;
  status?: string;
}): Promise<ScheduleResponse> {
  const res = await api.get('/bookings/schedule', { params });
  return res.data.data;
}

export async function createWalkInBookingApi(payload: CreateWalkInBookingPayload) {
  const res = await api.post('/bookings', payload);
  return res.data;
}

export async function updateBookingStatusApi(
  bookingId: number,
  status: string,
  paymentMethod?: string
) {
  const res = await api.patch(`/bookings/${bookingId}/status`, {
    status,
    paymentMethod,
  });
  return res.data;
}

export async function createMaintenanceApi(payload: CreateMaintenancePayload) {
  const res = await api.post('/bookings/maintenances', payload);
  return res.data;
}

export async function deleteMaintenanceApi(maintenanceId: number) {
  const res = await api.delete(`/bookings/maintenances/${maintenanceId}`, {
    headers: { 'X-Skip-Confirm': '1' },
  });
  return res.data;
}

// ============================================================================
// SPRINT 3 API CALLS (S3-07, S3-08, S3-09, S3-10)
// ============================================================================

export async function getCourtAvailabilityApi(
  courtId: number,
  date: string
): Promise<CourtAvailabilityResponse> {
  const res = await api.get('/bookings/availability', {
    params: { courtId, date },
  });
  return res.data.data;
}

export async function getBookingQuoteApi(params: {
  courtId: number;
  bookingDate: string;
  startTime: string;
  endTime: string;
}): Promise<BookingQuoteResponse> {
  const res = await api.post('/bookings/quote', params);
  return res.data.data;
}

export async function getMyBookingsApi(params?: {
  status?: string;
  paymentStatus?: string;
  facilityId?: string;
  courtId?: string;
  sportId?: string;
  startDate?: string;
  endDate?: string;
  keyword?: string;
}): Promise<PlayerBookingItem[]> {
  const res = await api.get('/bookings', { params });
  return res.data.data || [];
}

export const getPlayerBookingsApi = getMyBookingsApi;
export const getOwnerBookingsListApi = getMyBookingsApi;

export async function getBookingCartQuoteApi(
  items: {
    cartItemId?: string;
    courtId: number;
    bookingDate: string;
    startTime: string;
    endTime: string;
  }[]
): Promise<BookingCartQuoteResponse> {
  const res = await api.post('/bookings/cart/quote', { items });
  return res.data.data;
}

export async function checkoutBookingCartApi(payload: {
  items: {
    courtId: number;
    bookingDate: string;
    startTime: string;
    endTime: string;
  }[];
  paymentMethod?: string;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
}): Promise<{
  success: boolean;
  message: string;
  data: {
    totalBookings: number;
    totalPrice: number;
    firstBookingId: number | null;
    bookings: PlayerBookingItem[];
  };
}> {
  const res = await api.post('/bookings/cart/checkout', payload, {
    headers: { 'X-Skip-Confirm': '1' },
  });
  return res.data;
}

export async function rejectOnlineBookingApi(
  bookingId: number,
  reason: string
): Promise<{
  success: boolean;
  message: string;
  data: PlayerBookingItem;
}> {
  const res = await api.post(`/bookings/${bookingId}/reject`, { reason });
  return res.data;
}

export async function getBookingByIdApi(bookingId: number): Promise<PlayerBookingItem> {
  const res = await api.get(`/bookings/${bookingId}`);
  return res.data.data;
}

export async function initiateBookingPaymentApi(
  bookingId: number,
  payload: {
    paymentMethod: 'VNPAY' | 'MOMO' | 'VIETQR';
    paymentType?: 'FULL_PAYMENT' | 'DEPOSIT';
    amount?: number;
  }
): Promise<PaymentSessionResponse> {
  const res = await api.post(`/bookings/${bookingId}/payment/init`, payload);
  return res.data.data;
}

export async function triggerSandboxWebhookApi(payload: Record<string, unknown>) {
  const res = await api.post('/bookings/payment/webhook', payload);
  return res.data;
}

export async function getVietQrFallbackApi(
  bookingId: number,
  paymentType: 'FULL_PAYMENT' | 'DEPOSIT' = 'FULL_PAYMENT'
): Promise<VietQrPayload> {
  const res = await api.get(`/bookings/${bookingId}/payment/vietqr`, {
    params: { paymentType },
  });
  return res.data.data;
}

export async function confirmVietQrPaymentApi(
  bookingId: number,
  payload?: {
    paymentType?: 'FULL_PAYMENT' | 'DEPOSIT';
    bankRefCode?: string;
    amount?: number;
  }
) {
  const res = await api.post(`/bookings/${bookingId}/payment/vietqr-confirm`, payload || {});
  return res.data;
}

export async function cancelBookingWithRefundApi(
  bookingId: number,
  cancelReason: string
) {
  const res = await api.post(
    `/bookings/${bookingId}/cancel`,
    { cancelReason },
    { headers: { 'X-Skip-Confirm': '1' } }
  );
  return res.data;
}

// ============================================================================
// SPRINT 4 API CALLS (S4-16): THU PHẦN CÒN LẠI TẠI QUẦY & ĐỐI SOÁT TIỀN CỌC
// ============================================================================

export interface BookingReconciliationItem {
  bookingId: number;
  bookingCode: string;
  facilityId: number | null;
  facilityName: string;
  courtId: number;
  courtName: string;
  sportName?: string;
  playerName: string;
  playerPhone: string;
  bookingDate: string;
  startTime: string;
  endTime: string;
  bookingStatus: string;
  paymentStatus: string;
  paymentMethod?: string | null;
  depositRate: number;
  expectedDeposit: number;
  totalPrice: number;
  depositCollected: number;
  remainingCollected: number;
  totalCollected: number;
  refundedAmount: number;
  netCollected: number;
  outstandingBalance: number;
  txDiscrepancy: number;
  isBalanced: boolean;
  reconciliationState:
    | 'RECONCILED_PAID'
    | 'DEPOSIT_PAID_PENDING_BALANCE'
    | 'UNPAID'
    | 'REFUNDED'
    | 'CANCELLED'
    | 'DISCREPANCY';
  transactionCount: number;
  transactions: BookingTransactionItem[];
}

export interface BookingReconciliationResponse {
  summary: {
    totalBookings: number;
    totalBookingValue: number;
    totalDepositCollected: number;
    totalRemainingCollected: number;
    totalRefunded: number;
    totalNetCollected: number;
    totalOutstanding: number;
    reconciledPaidCount: number;
    depositPendingBalanceCount: number;
    unpaidCount: number;
    discrepancyCount: number;
  };
  items: BookingReconciliationItem[];
}

export async function settleRemainingBalanceApi(
  bookingId: number,
  payload: {
    amount?: number;
    paymentMethod?: 'CASH' | 'BANK_TRANSFER' | 'VIETQR' | 'MOMO' | 'VNPAY';
    note?: string;
    markCompleted?: boolean;
  }
) {
  const res = await api.post(`/bookings/${bookingId}/settle-remaining`, payload);
  return res.data;
}

export async function getBookingReconciliationApi(params?: {
  facilityId?: string;
  reconciliationState?: string;
  startDate?: string;
  endDate?: string;
  keyword?: string;
}): Promise<BookingReconciliationResponse> {
  const res = await api.get('/bookings/reconciliation', { params });
  return res.data.data;
}
