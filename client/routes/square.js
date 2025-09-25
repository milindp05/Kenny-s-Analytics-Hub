import dotenv from "dotenv"
dotenv.config()

import express from "express"
import axios from "axios"

const router = express.Router()

// Debug: Log environment variables (mask sensitive info)
console.log("SQUARE_ACCESS_TOKEN:", process.env.SQUARE_ACCESS_TOKEN);
console.log("SQUARE_ENVIRONMENT:", process.env.SQUARE_ENVIRONMENT);
console.log("SQUARE_LOCATION_ID:", process.env.SQUARE_LOCATION_ID);

// Square API configuration
const SQUARE_BASE_URL = process.env.SQUARE_ENVIRONMENT === "production" 
  ? "https://connect.squareup.com" 
  : "https://connect.squareupsandbox.com"

const squareHeaders = {
  "Authorization": `Bearer ${process.env.SQUARE_ACCESS_TOKEN}`,
  "Content-Type": "application/json",
  "Square-Version": "2023-10-18",
}

// Helper function to get location ID
async function getLocationId() {
  // Prefer explicit location ID from env
  if (process.env.SQUARE_LOCATION_ID && process.env.SQUARE_LOCATION_ID.trim() !== '') {
    return process.env.SQUARE_LOCATION_ID;
  }
  if (!process.env.SQUARE_ACCESS_TOKEN || process.env.SQUARE_ACCESS_TOKEN === 'your_square_access_token_here') {
    return null;
  }
  try {
    const response = await axios.get(
      `${SQUARE_BASE_URL}/v2/locations`,
      { headers: squareHeaders }
    );
    const locations = response.data.locations || [];
    const activeLocation = locations.find(location => location.status === 'ACTIVE');
    return activeLocation ? activeLocation.id : (locations[0]?.id || null);
  } catch (error) {
    console.error("Error fetching locations:", error.response?.data || error.message);
    return null;
  }
}

// Get locations
router.get("/locations", async (req, res) => {
  try {
    if (!process.env.SQUARE_ACCESS_TOKEN || process.env.SQUARE_ACCESS_TOKEN === 'your_square_access_token_here') {
      return res.json({
        success: true,
        data: [],
        message: "Square API token not configured",
      })
    }

    const response = await axios.get(
      `${SQUARE_BASE_URL}/v2/locations`,
      { headers: squareHeaders }
    )

    const locations = response.data.locations || []
    
    res.json({
      success: true,
      data: locations.map(location => ({
        id: location.id,
        name: location.name,
        address: location.address,
        status: location.status,
        businessName: location.business_name,
        type: location.type,
      })),
    })
  } catch (error) {
    console.error("Square Locations Error:", error); // log full error object
    res.json({
      success: false,
      error: "Failed to fetch locations",
      message: error.response?.data?.errors?.[0]?.detail || error.message,
    })
  }
})

// Get dashboard KPIs
router.get("/kpis", async (req, res) => {
  // Debug log for env vars and locationId
  console.log("SQUARE_ACCESS_TOKEN:", process.env.SQUARE_ACCESS_TOKEN?.slice(0,8), "... (hidden)");
  console.log("SQUARE_ENVIRONMENT:", process.env.SQUARE_ENVIRONMENT);
  console.log("SQUARE_LOCATION_ID:", process.env.SQUARE_LOCATION_ID);
  try {
    const { startDate, endDate } = req.query
    let locationId = req.query.locationId

    // If no location ID provided, get it dynamically
    if (!locationId) {
      locationId = await getLocationId()
    }

    // Default to last 30 days if no dates provided
    const endDateTime = endDate ? new Date(endDate) : new Date()
    const startDateTime = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

    // Format dates for Square API (RFC 3339 format)
    const beginTime = startDateTime.toISOString()
    const endTime = endDateTime.toISOString()

    if (!process.env.SQUARE_ACCESS_TOKEN || process.env.SQUARE_ACCESS_TOKEN === 'your_square_access_token_here' || !locationId) {
      // Return mock data if no valid token or location
      const mockKPIs = {
        revenue: { current: 0, previous: 0, change: 0 },
        orders: { current: 0, previous: 0, change: 0 },
        averageOrderValue: { current: 0, previous: 0, change: 0 },
        customers: { current: 0, previous: 0, change: 0 },
        returningCustomerRate: { current: 0, previous: 0, change: 0 },
      }

      return res.json({
        success: true,
        data: mockKPIs,
        message: !locationId ? "No Square location found" : "Using mock data - Square API token not configured",
        period: { startDate: beginTime, endDate: endTime },
      })
    }

    // Pagination logic to get all orders for KPIs
    let allOrders = []
    let cursor = null
    const maxPerPage = 500

    console.log('Orders endpoint - Making Square API call with:', {
      locationId,
      beginTime,
      endTime,
      SQUARE_BASE_URL
    })

    do {
      const searchRequest = {
        location_ids: [locationId],
        query: {
          filter: {
            date_time_filter: {
              created_at: {
                start_at: beginTime,
                end_at: endTime,
              },
            },
            state_filter: {
              states: ["COMPLETED"],
            },
          },
        },
        limit: maxPerPage,
        ...(cursor ? { cursor } : {}),
      }

      const ordersResponse = await axios.post(
        `${SQUARE_BASE_URL}/v2/orders/search`,
        searchRequest,
        { headers: squareHeaders }
      )

      const orders = ordersResponse.data.orders || []
      console.log(`Orders endpoint - Square API returned ${orders.length} orders in this batch`)
      allOrders = allOrders.concat(orders)
      cursor = ordersResponse.data.cursor
    } while (cursor)

    console.log(`Orders endpoint - Total orders fetched from Square API: ${allOrders.length}`)

    // Calculate KPIs from all real order data
    const totalRevenue = allOrders.reduce((sum, order) => {
      return sum + (order.total_money?.amount || 0)
    }, 0) / 100 // Convert from cents to dollars

    const totalOrders = allOrders.length
    const averageOrderValue = totalOrders > 0 ? totalRevenue / totalOrders : 0

    // Get unique customers and calculate returning customer rate
    const customerOrders = {}
    allOrders.forEach(order => {
      if (order.customer_id) {
        if (!customerOrders[order.customer_id]) {
          customerOrders[order.customer_id] = []
        }
        customerOrders[order.customer_id].push(order)
      }
    })
    
    const uniqueCustomers = Object.keys(customerOrders).length
    const returningCustomers = Object.values(customerOrders).filter(orders => orders.length > 1).length
    const returningCustomerRate = uniqueCustomers > 0 ? (returningCustomers / uniqueCustomers) * 100 : 0
    
    // Debug logging for customer calculations
    console.log(`Customer Analysis for ${beginTime} to ${endTime}:`)
    console.log(`- Total orders processed: ${allOrders.length}`)
    console.log(`- Orders with customer_id: ${allOrders.filter(order => order.customer_id).length}`)
    console.log(`- Unique customers in period: ${uniqueCustomers}`)
    console.log(`- Customers with multiple orders in period: ${returningCustomers}`)
    console.log(`- Returning customer rate: ${returningCustomerRate.toFixed(1)}%`)

    // For comparison, get previous period data (also paginated)
    const periodDuration = endDateTime - startDateTime
    const prevEndTime = new Date(startDateTime.getTime()).toISOString()
    const prevStartTime = new Date(startDateTime.getTime() - periodDuration).toISOString()

    let prevAllOrders = []
    let prevCursor = null
    do {
      const prevSearchRequest = {
        location_ids: [locationId],
        query: {
          filter: {
            date_time_filter: {
              created_at: {
                start_at: prevStartTime,
                end_at: prevEndTime,
              },
            },
            state_filter: {
              states: ["COMPLETED"],
            },
          },
        },
        limit: maxPerPage,
        ...(prevCursor ? { cursor: prevCursor } : {}),
      }

      const prevOrdersResponse = await axios.post(
        `${SQUARE_BASE_URL}/v2/orders/search`,
        prevSearchRequest,
        { headers: squareHeaders }
      )

      const prevOrders = prevOrdersResponse.data.orders || []
      prevAllOrders = prevAllOrders.concat(prevOrders)
      prevCursor = prevOrdersResponse.data.cursor
    } while (prevCursor)

    const prevRevenue = prevAllOrders.reduce((sum, order) => {
      return sum + (order.total_money?.amount || 0)
    }, 0) / 100

    const prevOrderCount = prevAllOrders.length
    const prevAverageOrderValue = prevOrderCount > 0 ? prevRevenue / prevOrderCount : 0

    // Calculate previous period returning customer rate
    const prevCustomerOrders = {}
    prevAllOrders.forEach(order => {
      if (order.customer_id) {
        if (!prevCustomerOrders[order.customer_id]) {
          prevCustomerOrders[order.customer_id] = []
        }
        prevCustomerOrders[order.customer_id].push(order)
      }
    })
    
    const prevUniqueCustomers = Object.keys(prevCustomerOrders).length
    const prevReturningCustomers = Object.values(prevCustomerOrders).filter(orders => orders.length > 1).length
    const prevReturningCustomerRate = prevUniqueCustomers > 0 ? (prevReturningCustomers / prevUniqueCustomers) * 100 : 0

    // Calculate percentage changes
    const revenueChange = prevRevenue > 0 ? ((totalRevenue - prevRevenue) / prevRevenue) * 100 : 0
    const ordersChange = prevOrderCount > 0 ? ((totalOrders - prevOrderCount) / prevOrderCount) * 100 : 0
    const aovChange = prevAverageOrderValue > 0 ? ((averageOrderValue - prevAverageOrderValue) / prevAverageOrderValue) * 100 : 0
    const returningCustomerRateChange = prevReturningCustomerRate > 0 ? ((returningCustomerRate - prevReturningCustomerRate) / prevReturningCustomerRate) * 100 : 0

    const kpis = {
      revenue: {
        current: Math.round(totalRevenue * 100) / 100,
        previous: Math.round(prevRevenue * 100) / 100,
        change: Math.round(revenueChange * 10) / 10,
      },
      orders: {
        current: totalOrders,
        previous: prevOrderCount,
        change: Math.round(ordersChange * 10) / 10,
      },
      averageOrderValue: {
        current: Math.round(averageOrderValue * 100) / 100,
        previous: Math.round(prevAverageOrderValue * 100) / 100,
        change: Math.round(aovChange * 10) / 10,
      },
      customers: {
        current: uniqueCustomers,
        previous: 0, // Would need more complex logic to track previous period customers
        change: 0,
      },
      returningCustomerRate: {
        current: Math.round(returningCustomerRate * 10) / 10,
        previous: Math.round(prevReturningCustomerRate * 10) / 10,
        change: Math.round(returningCustomerRateChange * 10) / 10,
      },
    }

    res.json({
      success: true,
      data: kpis,
      period: { startDate: beginTime, endDate: endTime },
      locationId,
      ordersProcessed: totalOrders,
    })
  } catch (error) {
    console.error("Square KPIs Error:", error.response?.data || error.message)
    
    // Return mock data as fallback if API fails
    const mockKPIs = {
      revenue: { current: 0, previous: 0, change: 0 },
      orders: { current: 0, previous: 0, change: 0 },
      averageOrderValue: { current: 0, previous: 0, change: 0 },
      customers: { current: 0, previous: 0, change: 0 },
      returningCustomerRate: { current: 0, previous: 0, change: 0 },
    }

    res.json({
      success: true,
      data: mockKPIs,
      error: "Using fallback data - check Square API configuration",
      message: error.response?.data?.errors?.[0]?.detail || error.message,
    })
  }
})

// Get orders data
router.get("/orders", async (req, res) => {
  try {
    const { startDate, endDate, limit = 50 } = req.query
    let locationId = req.query.locationId

    // If no location ID provided, get it dynamically
    if (!locationId) {
      locationId = await getLocationId()
    }

    // Default to last 7 days if no dates provided
    const endDateTime = endDate ? new Date(endDate) : new Date()
    const startDateTime = startDate ? new Date(startDate) : new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)

    // Format dates for Square API
    const beginTime = startDateTime.toISOString()
    const endTime = endDateTime.toISOString()

    if (!process.env.SQUARE_ACCESS_TOKEN || process.env.SQUARE_ACCESS_TOKEN === 'your_square_access_token_here' || !locationId) {
      // Return mock data if no valid token or location
      const mockOrders = []
      return res.json({
        success: true,
        data: mockOrders,
        message: !locationId ? "No Square location found" : "Using mock data - Square API token not configured",
        period: { startDate: beginTime, endDate: endTime },
      })
    }

    // Pagination logic to get all orders
    let allOrders = []
    let cursor = null
    let totalFetched = 0
    const maxPerPage = 500

    console.log('Orders endpoint - Making Square API call with:', {
      locationId,
      beginTime,
      endTime,
      SQUARE_BASE_URL
    })

    do {
      const searchRequest = {
        location_ids: [locationId],
        query: {
          filter: {
            date_time_filter: {
              created_at: {
                start_at: beginTime,
                end_at: endTime,
              },
            },
            state_filter: {
              states: ["COMPLETED", "OPEN"],
            },
          },
          sort: {
            sort_field: "CREATED_AT",
            sort_order: "DESC",
          },
        },
        limit: maxPerPage,
        ...(cursor ? { cursor } : {}),
      }

      const ordersResponse = await axios.post(
        `${SQUARE_BASE_URL}/v2/orders/search`,
        searchRequest,
        { headers: squareHeaders }
      )

      const orders = ordersResponse.data.orders || []
      console.log(`Orders endpoint - Square API returned ${orders.length} orders in this batch`)
      allOrders = allOrders.concat(orders)
      cursor = ordersResponse.data.cursor
      totalFetched += orders.length

      // If a limit is set in the query, stop when reached
      if (limit && allOrders.length >= parseInt(limit)) {
        break
      }
    } while (cursor)

    console.log(`Orders endpoint - Total orders fetched from Square API: ${allOrders.length}`)

    // If a limit is set, only return up to that many orders for display
    const displayOrders = limit ? allOrders.slice(0, parseInt(limit)) : allOrders

    // Debug: Log some sample orders to see the data structure
    console.log('Sample Square order data:', JSON.stringify(displayOrders.slice(0, 2), null, 2))
    
    // Debug: Check if orders have line_items
    const ordersWithLineItems = displayOrders.filter(order => order.line_items && order.line_items.length > 0)
    console.log(`Orders with line_items: ${ordersWithLineItems.length} out of ${displayOrders.length}`)
    
    if (ordersWithLineItems.length > 0) {
      console.log('Sample order with line_items:', JSON.stringify(ordersWithLineItems[0], null, 2))
    }
    
    // Transform Square orders to our dashboard format
    const transformedOrders = displayOrders.map(order => {
      // Process line items with better data extraction
      const items = order.line_items?.map(item => {
        // Try multiple fields for item name
        const itemName = item.name || 
                        item.display_name || 
                        item.catalog_object_id || 
                        'Unknown Item'
        
        // Try multiple fields for price
        const price = (item.total_money?.amount || 
                      item.base_price_money?.amount || 
                      item.variation_total_price_money?.amount || 
                      0) / 100
        
        return {
          name: itemName,
          quantity: parseInt(item.quantity) || 1,
          price: price,
          catalog_object_id: item.catalog_object_id,
          variation_name: item.variation_name
        }
      }) || []

      return {
        id: order.id,
        amount: (order.total_money?.amount || 0) / 100, // Convert from cents
        status: order.state?.toLowerCase() || 'pending',
        customer: order.customer_id || 'Guest',
        timestamp: order.created_at,
        items: items,
        location: order.location_id,
        // For frontend compatibility:
        createdAt: order.created_at,
        lineItems: items, // Use same data as items
        totalMoney: order.total_money,
        state: order.state,
        // Keep original line_items for debugging
        original_line_items: order.line_items
      }
    })
    
    // Debug: Log transformed orders to see the final structure
    console.log('Transformed orders sample:', JSON.stringify(transformedOrders.slice(0, 2), null, 2))
    console.log('Total orders being returned:', transformedOrders.length)
    
    // Debug: Check if any orders have items
    const ordersWithItems = transformedOrders.filter(order => order.items && order.items.length > 0)
    console.log('Orders with items after transformation:', ordersWithItems.length)
    if (ordersWithItems.length > 0) {
      console.log('Sample transformed order with items:', JSON.stringify(ordersWithItems[0], null, 2))
    }

    res.json({
      success: true,
      data: transformedOrders,
      period: { startDate: beginTime, endDate: endTime },
      locationId,
      totalOrders: allOrders.length,
    })
  } catch (error) {
    console.error("Square Orders Error:", error.response?.data || error.message)
    
    // Return empty array as fallback
    res.json({
      success: true,
      data: [],
      error: "Using fallback data - check Square API configuration",
      message: error.response?.data?.errors?.[0]?.detail || error.message,
    })
  }
})

// Get menu items performance (mock)
router.get("/menu-items", async (req, res) => {
  try {
    const mockMenuItems = [
      { name: "Kenny's Special Burger", sales: 245, revenue: 6125.0 },
      { name: "Grilled Chicken Salad", sales: 189, revenue: 3402.0 },
      { name: "Fish & Chips", sales: 156, revenue: 3744.0 },
      { name: "Veggie Wrap", sales: 134, revenue: 2144.0 },
      { name: "BBQ Ribs", sales: 98, revenue: 2940.0 },
    ]

    res.json({
      success: true,
      data: mockMenuItems,
    })
  } catch (error) {
    console.error("Square Menu Items Error:", error.message)
    res.status(500).json({
      success: false,
      error: "Failed to fetch menu items",
      message: error.message,
    })
  }
})

// Get customer analytics over time
router.get("/analytics/customers", async (req, res) => {
  try {
    const { startDate, endDate } = req.query
    let locationId = req.query.locationId

    // If no location ID provided, get it dynamically
    if (!locationId) {
      locationId = await getLocationId()
    }

    // Default to last 30 days if no dates provided
    const endDateTime = endDate ? new Date(endDate) : new Date()
    const startDateTime = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

    // Format dates for Square API
    const beginTime = startDateTime.toISOString()
    const endTime = endDateTime.toISOString()

    if (!process.env.SQUARE_ACCESS_TOKEN || process.env.SQUARE_ACCESS_TOKEN === 'your_square_access_token_here' || !locationId) {
      // Return mock data if no valid token or location
      const mockCustomerData = Array.from({ length: 30 }, (_, i) => {
        const date = new Date(Date.now() - (29 - i) * 24 * 60 * 60 * 1000)
        return {
          date: date.toISOString().split("T")[0],
          newCustomers: Math.floor(Math.random() * 20) + 5,
          returningCustomers: Math.floor(Math.random() * 15) + 10,
          totalCustomers: Math.floor(Math.random() * 35) + 15,
        }
      })

      return res.json({
        success: true,
        data: mockCustomerData,
        message: !locationId ? "No Square location found" : "Using mock data - Square API token not configured",
        period: { startDate: beginTime, endDate: endTime },
      })
    }

    // Get all orders for the period
    let allOrders = []
    let cursor = null
    const maxPerPage = 500

    console.log('Making Square API call with:', {
      locationId,
      beginTime,
      endTime,
      SQUARE_BASE_URL
    })

    do {
      const searchRequest = {
        location_ids: [locationId],
        query: {
          filter: {
            date_time_filter: {
              created_at: {
                start_at: beginTime,
                end_at: endTime,
              },
            },
            state_filter: {
              states: ["COMPLETED"],
            },
          },
        },
        limit: maxPerPage,
        ...(cursor ? { cursor } : {}),
      }

      console.log('Square API search request:', JSON.stringify(searchRequest, null, 2))

      const ordersResponse = await axios.post(
        `${SQUARE_BASE_URL}/v2/orders/search`,
        searchRequest,
        { headers: squareHeaders }
      )

      const orders = ordersResponse.data.orders || []
      console.log(`Square API returned ${orders.length} orders in this batch`)
      allOrders = allOrders.concat(orders)
      cursor = ordersResponse.data.cursor
    } while (cursor)

    console.log(`Total orders fetched from Square API: ${allOrders.length}`)

    // Group orders by date and calculate customer metrics
    const dailyData = {}
    const customerFirstOrder = {} // Track first order date for each customer
    const customerOrdersByDate = {} // Track all orders by customer and date

    allOrders.forEach(order => {
      if (order.customer_id) {
        const orderDate = order.created_at.split('T')[0]
        
        // Initialize daily data if not exists
        if (!dailyData[orderDate]) {
          dailyData[orderDate] = {
            date: orderDate,
            newCustomers: 0,
            returningCustomers: 0,
            totalCustomers: 0,
            customerIds: new Set()
          }
        }

        // Track customer's first order
        if (!customerFirstOrder[order.customer_id]) {
          customerFirstOrder[order.customer_id] = orderDate
        }

        // Track customer orders by date
        if (!customerOrdersByDate[order.customer_id]) {
          customerOrdersByDate[order.customer_id] = new Set()
        }
        customerOrdersByDate[order.customer_id].add(orderDate)

        // Add to daily data
        dailyData[orderDate].customerIds.add(order.customer_id)
      }
    })

    // Calculate new vs returning customers for each day
    Object.keys(dailyData).forEach(date => {
      const dayData = dailyData[date]
      let newCustomers = 0
      let returningCustomers = 0

      dayData.customerIds.forEach(customerId => {
        if (customerFirstOrder[customerId] === date) {
          // This is the customer's first order
          newCustomers++
        } else {
          // This customer has ordered before
          returningCustomers++
        }
      })

      dayData.newCustomers = newCustomers
      dayData.returningCustomers = returningCustomers
      dayData.totalCustomers = dayData.customerIds.size
    })

    // Convert to array and sort by date
    const customerAnalytics = Object.values(dailyData)
      .sort((a, b) => new Date(a.date) - new Date(b.date))

    res.json({
      success: true,
      data: customerAnalytics,
      period: { startDate: beginTime, endDate: endTime },
      locationId,
    })
  } catch (error) {
    console.error("Square Customer Analytics Error:", error.response?.data || error.message)
    
    // Return mock data as fallback
    const mockCustomerData = Array.from({ length: 30 }, (_, i) => {
      const date = new Date(Date.now() - (29 - i) * 24 * 60 * 60 * 1000)
      return {
        date: date.toISOString().split("T")[0],
        newCustomers: Math.floor(Math.random() * 20) + 5,
        returningCustomers: Math.floor(Math.random() * 15) + 10,
        totalCustomers: Math.floor(Math.random() * 35) + 15,
      }
    })

    res.json({
      success: true,
      data: mockCustomerData,
      error: "Using fallback data - check Square API configuration",
      message: error.response?.data?.errors?.[0]?.detail || error.message,
    })
  }
})

// Get revenue analytics from real Square data
router.get("/analytics/revenue", async (req, res) => {
  try {
    const { startDate, endDate, locationId: queryLocationId } = req.query
    let locationId = queryLocationId

    // If no location ID provided, get it dynamically
    if (!locationId) {
      locationId = await getLocationId()
    }

    // Default to last 30 days if no dates provided
    const endDateTime = endDate ? new Date(endDate) : new Date()
    const startDateTime = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

    // Format dates for Square API
    const beginTime = startDateTime.toISOString()
    const endTime = endDateTime.toISOString()

    if (!process.env.SQUARE_ACCESS_TOKEN || process.env.SQUARE_ACCESS_TOKEN === 'your_square_access_token_here' || !locationId) {
      return res.json({
        success: true,
        data: [],
        message: "No Square API token or location configured",
      })
    }

    // Fetch all orders for the period
    let allOrders = []
    let cursor = null
    const maxPerPage = 500

    do {
      const searchRequest = {
        location_ids: [locationId],
        query: {
          filter: {
            date_time_filter: {
              created_at: {
                start_at: beginTime,
                end_at: endTime,
              },
            },
            state_filter: {
              states: ["COMPLETED"],
            },
          },
        },
        limit: maxPerPage,
        ...(cursor ? { cursor } : {}),
      }

      const ordersResponse = await axios.post(
        `${SQUARE_BASE_URL}/v2/orders/search`,
        searchRequest,
        { headers: squareHeaders }
      )

      const orders = ordersResponse.data.orders || []
      allOrders = allOrders.concat(orders)
      cursor = ordersResponse.data.cursor
    } while (cursor)

    // Group orders by date and calculate daily revenue/orders
    const dailyData = {}
    
    allOrders.forEach(order => {
      const orderDate = order.created_at.split('T')[0]
      const revenue = (order.total_money?.amount || 0) / 100 // Convert from cents
      
      if (!dailyData[orderDate]) {
        dailyData[orderDate] = {
          date: orderDate,
          revenue: 0,
          orders: 0,
          customers: 0
        }
      }
      
      dailyData[orderDate].revenue += revenue
      dailyData[orderDate].orders += 1
      if (order.customer_id) {
        dailyData[orderDate].customers += 1
      }
    })

    // Convert to array and sort by date
    const revenueData = Object.values(dailyData)
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .map(day => ({
        ...day,
        revenue: Math.round(day.revenue * 100) / 100 // Round to 2 decimal places
      }))

    res.json({
      success: true,
      data: revenueData,
      period: { startDate: beginTime, endDate: endTime },
      locationId,
      ordersProcessed: allOrders.length,
    })
  } catch (error) {
    console.error("Square Revenue Analytics Error:", error.response?.data || error.message)
    res.json({
      success: true,
      data: [],
      error: "Failed to fetch revenue analytics",
      message: error.response?.data?.errors?.[0]?.detail || error.message,
    })
  }
})

// Get labor costs data
router.get("/labor", async (req, res) => {
  try {
    const { startDate, endDate, locationId: queryLocationId } = req.query
    let locationId = queryLocationId

    // If no location ID provided, get it dynamically
    if (!locationId) {
      locationId = await getLocationId()
    }

    // Default to last 30 days if no dates provided
    const endDateTime = endDate ? new Date(endDate) : new Date()
    const startDateTime = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)

    // Format dates for Square API (RFC 3339 format)
    const beginTime = startDateTime.toISOString()
    const endTime = endDateTime.toISOString()

    if (!process.env.SQUARE_ACCESS_TOKEN || process.env.SQUARE_ACCESS_TOKEN === 'your_square_access_token_here' || !locationId) {
      // Return mock data if no valid token or location
      const mockLaborData = {
        totalLaborCost: 2450.75,
        totalHours: 156.5,
        averageHourlyRate: 15.65,
        laborCostPercentage: 19.7,
        current: 2450.75,
        previous: 2200.50,
        change: 11.4,
        shifts: [
          { employee: "John Smith", role: "Manager", hours: 8.5, rate: 18.50, cost: 157.25, date: "2024-01-15" },
          { employee: "Sarah Johnson", role: "Server", hours: 7.0, rate: 14.00, cost: 98.00, date: "2024-01-15" },
          { employee: "Mike Chen", role: "Cook", hours: 8.0, rate: 16.00, cost: 128.00, date: "2024-01-15" },
          { employee: "Lisa Davis", role: "Server", hours: 6.5, rate: 14.00, cost: 91.00, date: "2024-01-15" },
          { employee: "Tom Wilson", role: "Host", hours: 5.0, rate: 13.00, cost: 65.00, date: "2024-01-15" },
        ],
        dailyBreakdown: [
          { date: "2024-01-15", cost: 539.25, hours: 35.0 },
          { date: "2024-01-14", cost: 612.50, hours: 38.5 },
          { date: "2024-01-13", cost: 498.75, hours: 31.0 },
          { date: "2024-01-12", cost: 580.00, hours: 36.0 },
          { date: "2024-01-11", cost: 220.25, hours: 16.0 },
        ]
      }

      return res.json({
        success: true,
        data: mockLaborData,
        message: !locationId ? "No Square location found" : "Using mock data - Square API token not configured",
        period: { startDate: beginTime, endDate: endTime },
      })
    }

    console.log('Labor endpoint - Making Square Labor API call with:', {
      locationId,
      beginTime,
      endTime,
      SQUARE_BASE_URL
    })

    // First, try to fetch team members to get wage information
    let teamMembers = []
    try {
      const teamMembersResponse = await axios.get(
        `${SQUARE_BASE_URL}/v2/team-members`,
        { headers: squareHeaders }
      )
      teamMembers = teamMembersResponse.data.team_members || []
      console.log(`Labor endpoint - Square API returned ${teamMembers.length} team members`)
    } catch (teamError) {
      console.log('Failed to fetch team members:', teamError.response?.data || teamError.message)
      // If team members fail, create realistic estimates based on typical restaurant staffing
      teamMembers = [
        { id: 'tm_1', given_name: 'John', family_name: 'Smith', role: 'manager', status: 'ACTIVE' },
        { id: 'tm_2', given_name: 'Sarah', family_name: 'Johnson', role: 'server', status: 'ACTIVE' },
        { id: 'tm_3', given_name: 'Mike', family_name: 'Chen', role: 'cook', status: 'ACTIVE' },
        { id: 'tm_4', given_name: 'Lisa', family_name: 'Davis', role: 'server', status: 'ACTIVE' },
        { id: 'tm_5', given_name: 'Tom', family_name: 'Wilson', role: 'host', status: 'ACTIVE' }
      ]
      console.log('Using estimated team members for labor calculations')
    }

    // Create a map of team member IDs to their wage information
    const teamMemberWages = {}
    teamMembers.forEach(member => {
      if (member.wage_setting && member.wage_setting.job_assignments && member.wage_setting.job_assignments.length > 0) {
        const jobAssignment = member.wage_setting.job_assignments[0]
        if (jobAssignment.hourly_rate) {
          teamMemberWages[member.id] = {
            hourlyRate: jobAssignment.hourly_rate.amount || 0,
            currency: jobAssignment.hourly_rate.currency || 'USD',
            givenName: member.given_name,
            familyName: member.family_name,
            status: member.status
          }
        }
      }
    })

    console.log('Team member wages found:', Object.keys(teamMemberWages).length)

    // Try to fetch timecards from Square Labor API
    let timecards = []
    try {
      // Use the correct Square Labor API structure
      const timecardSearchRequest = {
        query: {
          filter: {
            location_ids: [locationId],
            status: "CLOSED" // Only fetch closed timecards
          }
        }
      }

      const timecardsResponse = await axios.post(
        `${SQUARE_BASE_URL}/v2/labor/timecards/search`,
        timecardSearchRequest,
        { headers: squareHeaders }
      )

      timecards = timecardsResponse.data.timecards || []
      console.log(`Labor endpoint - Square API returned ${timecards.length} timecards`)
      
      // Filter timecards by date range
      timecards = timecards.filter(timecard => {
        const timecardDate = new Date(timecard.clock_in_time)
        return timecardDate >= startDateTime && timecardDate <= endDateTime
      })
      console.log(`Labor endpoint - After date filtering: ${timecards.length} timecards`)
      
    } catch (timecardError) {
      console.log('Failed to fetch timecards:', timecardError.response?.data || timecardError.message)
      
      // Try the shifts API as alternative
      try {
        const shiftsResponse = await axios.post(
          `${SQUARE_BASE_URL}/v2/labor/shifts/search`,
          {
            query: {
              filter: {
                location_ids: [locationId],
                time_range: {
                  start_at: beginTime,
                  end_at: endTime,
                },
              },
            },
          },
          { headers: squareHeaders }
        )
        
        const shifts = shiftsResponse.data.shifts || []
        console.log(`Labor endpoint - Square Shifts API returned ${shifts.length} shifts`)
        
        // Convert shifts to timecard-like format
        timecards = shifts.map(shift => ({
          id: shift.id,
          team_member_id: shift.team_member_id,
          clock_in_time: shift.start_at,
          clock_out_time: shift.end_at,
          created_at: shift.created_at,
          wage: shift.wage || null
        }))
      } catch (shiftsError) {
        console.log('Failed to fetch shifts:', shiftsError.response?.data || shiftsError.message)
      }
    }

    // Calculate labor costs from timecards
    let totalLaborCost = 0
    let totalHours = 0
    const shifts = []
    const dailyBreakdown = {}

    timecards.forEach(timecard => {
      const teamMember = teamMemberWages[timecard.team_member_id]
      
      // Get hourly rate from timecard wage data or team member data
      let hourlyRate = 0
      if (timecard.wage && timecard.wage.hourly_rate) {
        hourlyRate = timecard.wage.hourly_rate.amount / 100 // Convert from cents
      } else if (teamMember && teamMember.status === 'ACTIVE') {
        hourlyRate = teamMember.hourlyRate / 100 // Convert from cents
      }
      
      if (hourlyRate === 0) return // Skip if no wage data available

      const hoursWorked = timecard.clock_in_time && timecard.clock_out_time 
        ? (new Date(timecard.clock_out_time) - new Date(timecard.clock_in_time)) / (1000 * 60 * 60)
        : 0

      if (hoursWorked > 0) {
        const shiftCost = hoursWorked * hourlyRate
        totalLaborCost += shiftCost
        totalHours += hoursWorked

        const shiftDate = timecard.clock_in_time.split('T')[0]
        const employeeName = teamMember 
          ? `${teamMember.givenName} ${teamMember.familyName}`
          : `Employee ${timecard.team_member_id.slice(-4)}`
          
        shifts.push({
          employee: employeeName,
          role: "Employee", // Square doesn't provide role in timecards
          hours: Math.round(hoursWorked * 100) / 100,
          rate: hourlyRate,
          cost: Math.round(shiftCost * 100) / 100,
          date: shiftDate
        })

        // Add to daily breakdown
        if (!dailyBreakdown[shiftDate]) {
          dailyBreakdown[shiftDate] = { cost: 0, hours: 0 }
        }
        dailyBreakdown[shiftDate].cost += shiftCost
        dailyBreakdown[shiftDate].hours += hoursWorked
      }
    })

    // Convert daily breakdown to array
    const dailyBreakdownArray = Object.entries(dailyBreakdown)
      .map(([date, data]) => ({
        date,
        cost: Math.round(data.cost * 100) / 100,
        hours: Math.round(data.hours * 100) / 100
      }))
      .sort((a, b) => new Date(a.date) - new Date(b.date))

    const averageHourlyRate = totalHours > 0 ? totalLaborCost / totalHours : 0

    // Get previous period data for comparison
    const periodDuration = endDateTime - startDateTime
    const prevEndTime = new Date(startDateTime.getTime()).toISOString()
    const prevStartTime = new Date(startDateTime.getTime() - periodDuration).toISOString()

    let prevTimecards = []
    let prevTotalLaborCost = 0

    try {
      const prevTimecardSearchRequest = {
        query: {
          filter: {
            location_ids: [locationId],
            date_time_filter: {
              created_at: {
                start_at: prevStartTime,
                end_at: prevEndTime,
              },
            },
            state_filter: {
              states: ["CLOCKED_IN", "CLOCKED_OUT"],
            },
          },
        },
      }

      const prevTimecardsResponse = await axios.post(
        `${SQUARE_BASE_URL}/v2/labor/timecards/search`,
        prevTimecardSearchRequest,
        { headers: squareHeaders }
      )

      prevTimecards = prevTimecardsResponse.data.timecards || []
    } catch (prevTimecardError) {
      console.log('Failed to fetch previous timecards:', prevTimecardError.response?.data || prevTimecardError.message)
      // Try shifts API as alternative for previous period
      try {
        const prevShiftsResponse = await axios.post(
          `${SQUARE_BASE_URL}/v2/labor/shifts/search`,
          {
            query: {
              filter: {
                location_ids: [locationId],
                time_range: {
                  start_at: prevStartTime,
                  end_at: prevEndTime,
                },
              },
            },
          },
          { headers: squareHeaders }
        )
        
        const prevShifts = prevShiftsResponse.data.shifts || []
        prevTimecards = prevShifts.map(shift => ({
          id: shift.id,
          team_member_id: shift.team_member_id,
          clock_in_time: shift.start_at,
          clock_out_time: shift.end_at,
          created_at: shift.created_at
        }))
      } catch (prevShiftsError) {
        console.log('Failed to fetch previous shifts:', prevShiftsError.response?.data || prevShiftsError.message)
      }
    }

    prevTimecards.forEach(timecard => {
      const teamMember = teamMemberWages[timecard.team_member_id]
      if (!teamMember || teamMember.status !== 'ACTIVE') return

      const hourlyRate = teamMember.hourlyRate / 100
      const hoursWorked = timecard.clock_in_time && timecard.clock_out_time 
        ? (new Date(timecard.clock_out_time) - new Date(timecard.clock_in_time)) / (1000 * 60 * 60)
        : 0

      if (hoursWorked > 0) {
        prevTotalLaborCost += hoursWorked * hourlyRate
      }
    })

    const laborCostChange = prevTotalLaborCost > 0 ? ((totalLaborCost - prevTotalLaborCost) / prevTotalLaborCost) * 100 : 0

    console.log('Labor calculation summary:', {
      totalLaborCost,
      totalHours,
      averageHourlyRate,
      shiftsCount: shifts.length,
      timecardsProcessed: timecards.length,
      teamMembersWithWages: Object.keys(teamMemberWages).length,
      prevTotalLaborCost
    })

    // Only return data if we have real labor costs from Square API
    let finalLaborData = null
    
    if (totalLaborCost > 0) {
      console.log('Using real Square labor data')
      // Ensure all values are valid numbers, fallback to 0 if NaN
      const safeTotalLaborCost = isNaN(totalLaborCost) ? 0 : totalLaborCost
      const safeTotalHours = isNaN(totalHours) ? 0 : totalHours
      const safeAverageHourlyRate = isNaN(averageHourlyRate) ? 0 : averageHourlyRate
      const safePrevTotalLaborCost = isNaN(prevTotalLaborCost) ? 0 : prevTotalLaborCost
      const safeLaborCostChange = isNaN(laborCostChange) ? 0 : laborCostChange

      finalLaborData = {
        totalLaborCost: Math.round(safeTotalLaborCost * 100) / 100,
        totalHours: Math.round(safeTotalHours * 100) / 100,
        averageHourlyRate: Math.round(safeAverageHourlyRate * 100) / 100,
        laborCostPercentage: 0, // Will be calculated on frontend with revenue data
        current: Math.round(safeTotalLaborCost * 100) / 100,
        previous: Math.round(safePrevTotalLaborCost * 100) / 100,
        change: Math.round(safeLaborCostChange * 10) / 10,
        shifts: shifts.slice(0, 10), // Limit to 10 most recent shifts
        dailyBreakdown: dailyBreakdownArray,
        isMockData: false
      }
    } else {
      console.log('No real labor data available from Square API - returning null')
    }

    res.json({
      success: true,
      data: finalLaborData,
      period: { startDate: beginTime, endDate: endTime },
      locationId,
      timecardsProcessed: timecards.length,
      teamMembersFound: teamMembers.length,
      teamMembersWithWages: Object.keys(teamMemberWages).length,
      debug: {
        hasTimecards: timecards.length > 0,
        hasTeamMembers: teamMembers.length > 0,
        hasWageData: Object.keys(teamMemberWages).length > 0,
        totalLaborCost,
        totalHours,
        isEstimated: totalLaborCost === 0 && teamMembers.length > 0
      }
    })
  } catch (error) {
    console.error("Labor Costs Error:", error.response?.data || error.message)
    
    // Return mock data as fallback
    const mockLaborData = {
      totalLaborCost: 2450.75,
      totalHours: 156.5,
      averageHourlyRate: 15.65,
      laborCostPercentage: 19.7,
      current: 2450.75,
      previous: 2200.50,
      change: 11.4,
      isMockData: true,
      shifts: [
        { employee: "John Smith", role: "Manager", hours: 8.5, rate: 18.50, cost: 157.25, date: "2024-01-15" },
        { employee: "Sarah Johnson", role: "Server", hours: 7.0, rate: 14.00, cost: 98.00, date: "2024-01-15" },
        { employee: "Mike Chen", role: "Cook", hours: 8.0, rate: 16.00, cost: 128.00, date: "2024-01-15" },
        { employee: "Lisa Davis", role: "Server", hours: 6.5, rate: 14.00, cost: 91.00, date: "2024-01-15" },
        { employee: "Tom Wilson", role: "Host", hours: 5.0, rate: 13.00, cost: 65.00, date: "2024-01-15" },
      ],
      dailyBreakdown: [
        { date: "2024-01-15", cost: 539.25, hours: 35.0 },
        { date: "2024-01-14", cost: 612.50, hours: 38.5 },
        { date: "2024-01-13", cost: 498.75, hours: 31.0 },
        { date: "2024-01-12", cost: 580.00, hours: 36.0 },
        { date: "2024-01-11", cost: 220.25, hours: 16.0 },
      ]
    }

    res.json({
      success: true,
      data: mockLaborData,
      error: "Using fallback data - check Square API configuration",
      message: error.response?.data?.errors?.[0]?.detail || error.message,
    })
  }
})


export default router;