// TypeScript interfaces matching the FastAPI responses

export const ALL_STORES = 'All stores'

export interface Stats {
  total_orders: number
  confirmed: number
  shipped: number
  delivered: number
  cancelled: number
  total_spent: number
  // Unit-level counts (items kept vs cancelled, incl. partial cancellations)
  items_active?: number
  items_cancelled?: number
  stick_rate?: number
}

export interface StoreBreakdownRow extends Stats {
  store: string
  avg_order?: number
}

export interface Breakdown {
  scan: ScanHistory | null
  stores: StoreBreakdownRow[]
  totals: Stats
}

export interface SpendingItem {
  name: string
  image_url: string
  active_quantity: number
  cancelled_quantity: number
  total_spent: number
  stick_rate: number
  stores?: string[]
}

export interface OrderItem {
  name: string
  quantity: number
  cancelledQuantity?: number
  unitPrice: number
  itemType: string
  imageUrl: string
  sku?: string | null
}

export interface Order {
  id: number
  orderNumber: string
  store?: string | null
  orderDate: string | null
  expectedDeliveryDate: string | null
  shippedDate: string | null
  deliveredDate: string | null
  totalAmount: number
  status: string
  items?: OrderItem[]
}

export interface ScanHistory {
  id: number
  emailUsed: string
  store?: string | null
  startDate: string | null
  endDate: string | null
  totalOrders: number
  totalConfirmed: number
  totalShipped: number
  totalDelivered: number
  totalCancelled: number
  totalSpent: number
  scannedAt: string | null
}

export interface ScanDetail extends ScanHistory {
  isLatest?: boolean
  items: ScanItem[]
  stores?: StoreBreakdownRow[]
  orders: Order[]
}

export interface ScanItem {
  itemName: string
  totalQuantity: number
  cancelledQuantity: number
  totalSpent: number
  imageUrl: string
}

export interface ScanProgress {
  phase: string
  current: number
  total: number
  status: string
  // Overall 0..1 progress across every store in the scan (computed by the backend)
  progress?: number
  store?: string
  store_index?: number
  store_count?: number
  error?: string
}

export interface Provider {
  name: string
  enabled: boolean
  // custom_connection providers (AYCD Inbox) expose editable host/port fields.
  custom?: boolean
  defaultHost?: string
  defaultPort?: number
}

export interface Store {
  senderFilter: string
  enabled: boolean
}

export interface Credential {
  email: string
  provider: string
  password?: string
}

export interface UpdateInfo {
  updateAvailable: boolean
  latestVersion: string
  downloadUrl: string
}

// Electron API exposed via preload
declare global {
  interface Window {
    electronAPI: {
      backendUrl: string
    }
  }
}
