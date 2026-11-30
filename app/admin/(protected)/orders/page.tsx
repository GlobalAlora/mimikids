import { createServerClient } from '@/lib/supabase-server'
import { getDb } from '@/lib/db'
import OrdersClient from './OrdersClient'

export const dynamic = 'force-dynamic'

export default async function AdminOrdersPage() {
  let orders: unknown[] = []

  // Intentar primero con conexión directa (bypasa la REST API suspendida)
  try {
    const sql = getDb()
    if (sql) {
      const rows = await sql`SELECT * FROM orders ORDER BY created_at DESC`
      orders = rows as unknown[]
      return <OrdersClient initialOrders={orders as never} />
    }
  } catch {
    // conexión directa falló, intentar Supabase REST
  }

  try {
    const supabase = createServerClient()
    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false })

    if (!error && data) orders = data
  } catch {
    // ambos métodos fallaron
  }

  return <OrdersClient initialOrders={orders as never} />
}
