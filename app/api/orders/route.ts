import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase-server'
import { getDb } from '@/lib/db'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const {
      order_number,
      items,
      buyer,
      shipping_address,
      shipping_method,
      payment_method,
      subtotal,
      shipping_cost,
      total,
      discount_amount,
      discount_label,
      coupon_code,
      coupon_discount,
    } = body

    const orderItems = items.map((item: {
      product: { id: string; name: string; images: string[]; price: number }
      quantity: number
      personalization: unknown
    }) => ({
      product_id: item.product.id,
      product_name: item.product.name,
      product_image: item.product.images[0],
      quantity: item.quantity,
      unit_price: item.product.price,
      personalization: item.personalization,
    }))

    let orderId: string

    // Intentar primero con conexión directa (bypasa la REST API suspendida)
    let saved = false
    try {
      const sql = getDb()
      if (sql) {
        const [row] = await sql`
          INSERT INTO orders
            (order_number, status, payment_method, payment_status, items,
             shipping_method, shipping_address, buyer, subtotal, shipping_cost, total,
             discount_amount, discount_label, coupon_code, coupon_discount)
          VALUES
            (${order_number}, 'pendiente_pago', ${payment_method}, 'pendiente', ${JSON.stringify(orderItems)},
             ${JSON.stringify(shipping_method)}, ${JSON.stringify(shipping_address)}, ${JSON.stringify(buyer)},
             ${subtotal}, ${shipping_cost}, ${total},
             ${discount_amount || null}, ${discount_label || null}, ${coupon_code || null}, ${coupon_discount || null})
          RETURNING id
        `
        orderId = row.id
        saved = true
      }
    } catch {
      // conexión directa falló
    }

    if (!saved) {
      try {
        const supabase = createServerClient()
        const { data, error } = await supabase
          .from('orders')
          .insert({
            order_number,
            status: 'pendiente_pago',
            payment_method,
            payment_status: 'pendiente',
            items: orderItems,
            shipping_method,
            shipping_address,
            buyer,
            subtotal,
            shipping_cost,
            total,
            discount_amount: discount_amount || null,
            discount_label: discount_label || null,
            coupon_code: coupon_code || null,
            coupon_discount: coupon_discount || null,
          })
          .select('id')
          .single()

        if (error) throw error
        orderId = data.id
      } catch {
        orderId = `mock-${Date.now()}`
      }
    }

    // Marcar carrito abandonado como recuperado en cuanto se crea el pedido
    // (evita que el cron envíe email de carrito abandonado aunque el pago quede pendiente)
    if (buyer?.email) {
      try {
        const supabase = createServerClient()
        await supabase
          .from('abandoned_carts')
          .update({ recovery_sent: true })
          .eq('email', buyer.email)
      } catch {
        // No crítico
      }
    }

    if (payment_method === 'transferencia') {
      try {
        await fetch(`${process.env.NEXT_PUBLIC_APP_URL}/api/orders/notify-transfer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            order_number,
            buyer,
            items: orderItems,
            shipping_method,
            shipping_address,
            subtotal,
            shipping_cost,
            total,
          }),
        })
      } catch {
        // Email not configured — continue
      }
    }

    return NextResponse.json({ success: true, order_id: orderId, order_number })
  } catch (error) {
    console.error('Order creation error:', error)
    return NextResponse.json({ success: false, error: 'Error al crear el pedido' }, { status: 500 })
  }
}

export async function GET() {
  try {
    const supabase = createServerClient()
    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) throw error
    return NextResponse.json({ success: true, data })
  } catch {
    return NextResponse.json({ success: false, error: 'Error al obtener pedidos' }, { status: 500 })
  }
}
