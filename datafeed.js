import { makeApiRequest } from './helpers.js'
import { subscribeOnStream, unsubscribeFromStream } from './streaming.js'

const lastBarsCache = new Map()
let configurationData = {
	supported_resolutions: ['1', '5', '15', '60', '240', '1D'/*, '1W', '1M'*/],
}

async function getAllSymbols() {
	const data = await makeApiRequest('symbols')
	if (!data) return []
	let allSymbols = []
	const symbolTypes = Object.keys(data.Data)
	for (const symbolType of symbolTypes) {
		const pairs = data.Data[symbolType].pairs
		const symbols = pairs.map(pair => {
			return {
				symbol: pair.symbol,
				description: pair.description,
				exchange: '',
				digits: pair.digits,
				type: symbolType,
			}
		})
		allSymbols = [...allSymbols, ...symbols]
	}
	return allSymbols
}

function sendCallback(filtered, onResultReadyCallback) {
	const result = filtered.map(s => ({
		symbol: s.symbol,
		ticker: s.symbol,
		description: s.description,
		exchange: '',
		type: s.type
	}))
	onResultReadyCallback(result)
	return
}

export default {
	onReady: async (callback) => {
  		let categories = await makeApiRequest("categories")
  		const new_categories = categories.map(cat => ({
    		name: cat,
    		value: cat
  		}))
  		configurationData.symbols_types = [
			{ name: "All", value: "all" },
    		...new_categories
  		]
		setTimeout(() => callback(configurationData))
	},

	searchSymbols: async (
		userInput,
		exchange,
		symbolType,   
		onResultReadyCallback,
	) => {
		const symbols = await getAllSymbols()
        symbolType = symbolType || "all"
		let filtered = []
		if (symbolType && symbolType !== 'all') {
			filtered = symbols.filter(s => (s.type === symbolType && s.symbol.toLowerCase().startsWith(userInput.toLowerCase()))).sort((a, b) => a.symbol.localeCompare(b.symbol))
            sendCallback(filtered, onResultReadyCallback)
		}
		if (userInput && userInput.trim() !== "" && symbolType.trim() === "all") {
			filtered = symbols.filter(s =>
				s.symbol.toLowerCase().startsWith(userInput.toLowerCase())
			).sort((a, b) => a.symbol.localeCompare(b.symbol))
			sendCallback(filtered, onResultReadyCallback)
		} else {
			let sorted = symbols.sort((a, b) => a.symbol.localeCompare(b.symbol))
			sendCallback(sorted, onResultReadyCallback)
		}
	},

	resolveSymbol: async (
		symbolName,
		onSymbolResolvedCallback,
		onResolveErrorCallback,
		extension
	) => {
        const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone

		const symbols = await getAllSymbols()
		const symbolItem = symbols.find(({symbol}) => symbol === symbolName)
		if (!symbolItem) {
			onResolveErrorCallback('cannot resolve symbol')
			return
		}
        const pricescale = Math.pow(10, symbolItem.digits)
		window.currentSymbol = window.availableSymbols.find(s => s.Symbol === symbolItem.symbol)
		const symbolInfo = {
			ticker: symbolItem.symbol,
			name: symbolItem.symbol,
			description: symbolItem.description,
			type: symbolItem.type,
			// session: sessions, // '24x7',
			session: '24x7',
			timezone: timezone, // 'Etc/UTC',
			// timezone: 'Etc/UTC',
			minmov: 1,
			pricescale: pricescale,
			has_intraday: true,
			//	has_no_volume: true,
			visible_plots_set: 'ohlcv',
			has_weekly_and_monthly: false,
			supported_resolutions: configurationData.supported_resolutions,
			volume_precision: 2,
			data_status: 'streaming',
		}
		onSymbolResolvedCallback(symbolInfo)
	},

	getBars: async (symbolInfo, resolution, periodParams, onHistoryCallback, onErrorCallback) => {
		const {
			from,
			to,
			firstDataRequest
		} = periodParams
		const u = {
			symbol: symbolInfo.ticker,
			fromTs: from,
			toTs: to,
			limit: 100,
			resolution: resolution,
		}
		try {
  			if (window.connectionLost) {
				return onHistoryCallback([], {
					noData: true,
				})
			}
			const data = await makeApiRequest(`data/history`, u.symbol, u.fromTs, u.toTs, u.limit, u.resolution)
			if (!data) {
				return onHistoryCallback([], {
					noData: true,
				})
			}
			if (data.Response && data.Response === 'Error' || data.Data.length === 0) {
				onHistoryCallback([], {
					noData: true,
				})
				return
			}
			let bars = []
			let tz = 0 // window.tradingAccountData.ServerTimeZone * 60
			let offset = tz // -(new Date().getTimezoneOffset()) * 60
			data.Data.forEach(bar => {
				if ((bar.time) >= (from + offset) && (bar.time) <= (to + offset)) {
					bars = [...bars, {
						time: (bar.time) * 1000,
						low: bar.low,
						high: bar.high,
						open: bar.open,
						close: bar.close,
						volume: bar.volume
					}]
				}
			})
			if (firstDataRequest) {
				lastBarsCache.set(symbolInfo.full_name, {
					...bars[bars.length - 1],
				})
			}
			onHistoryCallback(bars, {
				noData: false,
			})
		} catch (error) {
			onErrorCallback(error)
		}
	},
	subscribeBars: (
		symbolInfo,
		resolution,
		onRealtimeCallback,
		subscriberUID,
		onResetCacheNeededCallback,
	) => {
		subscribeOnStream(
			symbolInfo,
			resolution,
			onRealtimeCallback,
			subscriberUID,
			onResetCacheNeededCallback,
			lastBarsCache.get(symbolInfo.full_name),
		)
	},
	unsubscribeBars: (subscriberUID) => {
		unsubscribeFromStream(subscriberUID)
	},
}