import React, { useState, useEffect } from 'react'
import { Users, Clock, DollarSign, TrendingUp, TrendingDown } from 'lucide-react'

const LaborCosts = ({ selectedLocation, startDate, endDate, revenue }) => {
  const [laborData, setLaborData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [isMockData, setIsMockData] = useState(false)

  useEffect(() => {
    fetchLaborData()
  }, [selectedLocation, startDate, endDate])

  const fetchLaborData = async () => {
    try {
      setLoading(true)
      setError("")
      
      const response = await fetch(
        `http://localhost:5000/api/square/labor?locationId=${selectedLocation}&startDate=${startDate}&endDate=${endDate}`
      )
      const result = await response.json()
      
      if (result.success) {
        if (result.data) {
          setLaborData(result.data)
          setIsMockData(result.data.isMockData || false)
        } else {
          setLaborData(null)
          setIsMockData(false)
        }
      } else {
        throw new Error(result.message || 'Failed to fetch labor data')
      }
    } catch (err) {
      setError(err.message)
      console.error("Failed to fetch labor data:", err)
    } finally {
      setLoading(false)
    }
  }

  const formatCurrency = (amount) => {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD'
    }).format(amount)
  }

  const formatPercentage = (value) => {
    return `${value > 0 ? '+' : ''}${value}%`
  }

  const getChangeIcon = (change) => {
    if (change > 0) return <TrendingUp className="h-4 w-4 text-red-500" />
    if (change < 0) return <TrendingDown className="h-4 w-4 text-green-500" />
    return null
  }

  const getChangeColor = (change) => {
    if (change > 0) return 'text-red-600'
    if (change < 0) return 'text-green-600'
    return 'text-gray-600'
  }

  if (loading) {
    return (
      <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-200">
        <div className="animate-pulse">
          <div className="h-6 bg-gray-200 rounded w-1/3 mb-4"></div>
          <div className="space-y-3">
            <div className="h-4 bg-gray-200 rounded w-1/2"></div>
            <div className="h-4 bg-gray-200 rounded w-1/4"></div>
            <div className="h-4 bg-gray-200 rounded w-1/3"></div>
          </div>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-200">
        <h3 className="text-xl font-bold text-gray-900 mb-4 font-['Poppins']">Labor Costs</h3>
        <div className="text-center py-8">
          <div className="text-red-500 text-4xl mb-4">⚠️</div>
          <p className="text-red-600 font-medium">Failed to load labor data</p>
          <p className="text-sm text-gray-500 mt-1">{error}</p>
        </div>
      </div>
    )
  }

  if (!laborData) {
    return (
      <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-200">
        <h3 className="text-xl font-bold text-gray-900 mb-4 font-['Poppins']">Labor Costs</h3>
        <div className="text-center py-8">
          <div className="text-blue-500 text-4xl mb-4">🔧</div>
          <p className="text-gray-700 font-medium">No Labor Data Available</p>
          <p className="text-gray-500 text-sm mt-2">
            Configure Square Labor API with timecard and wage settings to see real labor costs.
          </p>
        </div>
      </div>
    )
  }

  // Calculate labor cost percentage of revenue
  const laborCostPercentage = revenue && revenue > 0 
    ? ((laborData.current / revenue) * 100).toFixed(1)
    : 0

  return (
    <div className="bg-white rounded-xl shadow-sm p-6 border border-gray-200 hover:shadow-md transition-shadow">
      {/* Mock Data Warning Banner */}
      {isMockData && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 mb-6">
          <div className="flex items-center space-x-2">
            <div className="text-amber-500 text-lg">⚠️</div>
            <div>
              <p className="text-amber-800 font-medium text-sm">Demo Data</p>
              <p className="text-amber-700 text-xs">
                Labor costs are estimated. Configure Square Labor API permissions for real data.
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between mb-6">
        <h3 className="text-xl font-bold text-gray-900 font-['Poppins']">Labor Costs</h3>
        <div className="flex items-center space-x-2">
          <Users className="h-5 w-5 text-gray-500" />
          <span className="text-sm text-gray-500 font-medium">
            {new Date(startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} - {new Date(endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          </span>
        </div>
      </div>

      {/* Main Labor Cost Display */}
      <div className="text-center mb-6">
        <div className="flex items-center justify-center space-x-2 mb-2">
          <DollarSign className="h-6 w-6 text-gray-600" />
          <span className="text-3xl font-bold text-gray-900 font-['Poppins']">
            {formatCurrency(laborData.current)}
          </span>
          {getChangeIcon(laborData.change)}
        </div>
        <div className={`text-sm font-medium ${getChangeColor(laborData.change)}`}>
          {formatPercentage(laborData.change)} vs previous period
        </div>
        <div className="text-xs text-gray-500 mt-1">
          {laborCostPercentage}% of total revenue
        </div>
      </div>

      {/* Labor Metrics Grid */}
      <div className="grid grid-cols-2 gap-4 mb-6">
        <div className="bg-gray-50 rounded-lg p-4 text-center">
          <Clock className="h-5 w-5 text-blue-500 mx-auto mb-2" />
          <div className="text-lg font-bold text-gray-900 font-['Poppins']">
            {laborData.totalHours}h
          </div>
          <div className="text-xs text-gray-500">Total Hours</div>
        </div>
        <div className="bg-gray-50 rounded-lg p-4 text-center">
          <DollarSign className="h-5 w-5 text-green-500 mx-auto mb-2" />
          <div className="text-lg font-bold text-gray-900 font-['Poppins']">
            {formatCurrency(laborData.averageHourlyRate)}
          </div>
          <div className="text-xs text-gray-500">Avg Hourly Rate</div>
        </div>
      </div>

      {/* Recent Shifts */}
      {laborData.shifts && laborData.shifts.length > 0 && (
        <div className="space-y-3">
          <h4 className="text-sm font-semibold text-gray-700 mb-3">Recent Shifts</h4>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {laborData.shifts.slice(0, 5).map((shift, index) => (
              <div key={index} className="flex items-center justify-between py-2 px-3 bg-gray-50 rounded-lg">
                <div className="flex items-center space-x-3">
                  <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                    <Users className="h-4 w-4 text-blue-600" />
                  </div>
                  <div>
                    <div className="text-sm font-medium text-gray-900">{shift.employee}</div>
                    <div className="text-xs text-gray-500">{shift.role}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-sm font-semibold text-gray-900">
                    {formatCurrency(shift.cost)}
                  </div>
                  <div className="text-xs text-gray-500">
                    {shift.hours}h @ {formatCurrency(shift.rate)}/h
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Daily Breakdown Chart */}
      {laborData.dailyBreakdown && laborData.dailyBreakdown.length > 0 && (
        <div className="mt-6">
          <h4 className="text-sm font-semibold text-gray-700 mb-3">Daily Labor Costs</h4>
          <div className="space-y-2">
            {laborData.dailyBreakdown.slice(-7).map((day, index) => {
              const maxCost = Math.max(...laborData.dailyBreakdown.map(d => d.cost))
              const percentage = (day.cost / maxCost) * 100
              
              return (
                <div key={index} className="flex items-center space-x-3">
                  <div className="w-16 text-xs text-gray-500 font-medium">
                    {new Date(day.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  </div>
                  <div className="flex-1 bg-gray-200 rounded-full h-2">
                    <div 
                      className="bg-blue-500 h-2 rounded-full transition-all duration-500"
                      style={{ width: `${percentage}%` }}
                    ></div>
                  </div>
                  <div className="w-20 text-right">
                    <div className="text-sm font-semibold text-gray-900">
                      {formatCurrency(day.cost)}
                    </div>
                    <div className="text-xs text-gray-500">
                      {day.hours}h
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* No data message */}
      {(!laborData.shifts || laborData.shifts.length === 0) && (
        <div className="text-center py-8">
          <div className="text-gray-400 text-4xl mb-4">📊</div>
          <p className="text-gray-600 font-medium">No shift data available</p>
          <p className="text-sm text-gray-500 mt-1">Check your Square Labor API configuration</p>
        </div>
      )}
    </div>
  )
}

export default LaborCosts
