function aggregateBars(bars, resolution, offset) {
	const aggregated = []
	let group = []
	function getGroupKey(bar) {
		// const date = new Date((bar.time/* - offset*/) * 1000)
		// const bt = Math.floor((new Date(bar.time * 1000).getTime()) - (new Date().getTimezoneOffset() * 60 * 1000))
		const bt = bar.time * 1000
		const date = new Date((bar.time) * 1000)

		switch (resolution) {
			case '1':
				return Math.floor(bt / (1 * 60 * 1000))
			case '3':
				return Math.floor(bt / (3 * 60 * 1000))
			case '5':
				return Math.floor(bt / (5 * 60 * 1000))
			case '15':
				return Math.floor(bt / (15 * 60 * 1000))
			case '30':
				return Math.floor(bt / (30 * 60 * 1000))
			case '60':
				return Math.floor(bt / (60 * 60 * 1000))
			case '120':
				return Math.floor(bt / (120 * 60 * 1000))
			case '240':
				return Math.floor(bt / (240 * 60 * 1000))
			case '1D':
				// return Math.floor(date.getTime() / (1440 * 60 * 1000))
				// return `${bt.getUTCFullYear()}-${bt.getUTCMonth()}-${bt.getUTCDate()}`
				return `${date.getUTCFullYear()}-${date.getUTCMonth()}-${date.getUTCDate()}`
			case 'W': {
				// const firstDayOfWeek = new Date(date)
				const firstDayOfWeek = new Date(bt)
				firstDayOfWeek.setUTCDate(date.getUTCDate() - date.getUTCDay())
				return `${firstDayOfWeek.getUTCFullYear()}-${firstDayOfWeek.getUTCMonth()}-${firstDayOfWeek.getUTCDate()}`
			}
			case 'M':
				// return `${date.getUTCFullYear()}-${date.getUTCMonth()}`
				return `${bt.getUTCFullYear()}-${bt.getUTCMonth()}`
			default:
				return null
		}
	}

	let currentKey = null
	for (const b of bars) {
		const bar = {
			time: b[0], // + offset,
			open: b[1],
			high: b[2],
			low: b[3],
			close: b[4],
			volume: Number((b[5]).toFixed(0)),
		}
		const key = getGroupKey(bar)
		if (key !== currentKey) {
			if (group.length > 0) {
				aggregated.push({
					time: group[0].time,
					open: group[0].open,
					high: Math.max(...group.map(b => b.high)),
					low: Math.min(...group.map(b => b.low)),
					close: group[group.length - 1].close,
					volume: group.reduce((sum, b) => sum + b.volume, 0),
				})
			}
			group = [bar]
			currentKey = key
		} else {
			group.push(bar)
		}
	}

	if (group.length > 0) {
		aggregated.push({
			time: group[0].time,
			open: group[0].open,
			high: Math.max(...group.map(b => b.high)),
			low: Math.min(...group.map(b => b.low)),
			close: group[group.length - 1].close,
			volume: group.reduce((sum, b) => sum + b.volume, 0),
		})
	}

	return aggregated
}

let heavyRequestInprogress = false

export async function makeApiRequest(path, symbol, fromTs, toTs, limit, resolution) {
	if (heavyRequestInprogress) {
		// do not perform other requests until heavy completes
		return null
	}

	let loginSid = $('select.trading-account').val()

	if (path === 'symbols') {
		let responseData = null
		window.availableSymbols = []
		if (window.tradingAccountData?.AvailableSymbols?.success?.length) {
			let isMT4 = !!window.tradingAccountData.AvailableSymbols.success[0].ExternalUnused?.map
			responseData = transformData(window.tradingAccountData.AvailableSymbols, isMT4)
			window.availableSymbols = window.tradingAccountData.AvailableSymbols.success
		}
		return responseData

	} else if (path === 'categories') {
		let responseData = []
		if (window.tradingAccountData?.AvailableSymbols?.success?.length) {
			let isMT4 = !!window.tradingAccountData.AvailableSymbols.success[0].ExternalUnused?.map
			responseData = transformCategories(window.tradingAccountData.AvailableSymbols, isMT4)
		}
		return responseData
		
	} else if (path === 'data/history') {
		heavyRequestInprogress = true
		try {
			let data = []
			let tz = 0 // window.tradingAccountData.ServerTimeZone * 60
			let offset = tz // -new Date().getTimezoneOffset() * 60 - tz
			let from = fromTs + offset
			let to = toTs + offset
			const body = {
				loginSid: loginSid,
				resolution: resolution,
				from: from,
				to: to,
				symbol: symbol,
				session: window.session
			}
			let tdt = new Date().getTime()
			// console.log(`${tdt} ${symbol} ${resolution} ${from} ${to}`)
			let response = await internalRequest('/tvtrader/history', body)
			// console.log(`${symbol} ${resolution} ${from} ${to} ${response.success.length}`, response.success)
			if (response?.success?.length) {
				// response.success = response.success.map(r => {
				// 	r[0] -= tz
				// 	return r
				// })
				const responseData = response
				if (responseData.errors) {
					heavyRequestInprogress = false
					return null
				}
				const aggregated = aggregateBars(responseData.success, resolution, offset)
				if (aggregated.length) data = aggregated

				// console.log(symbol, resolution, from, to, responseData.success.length, aggregated.length)

				const fin_response = {
					Response: "Success",
					Type: 100,
					Aggregated: true,
					TimeTo: toTs,
					TimeFrom: fromTs,
					FirstValueInArray: true,
					ConversionType: {
						type: "force_direct",
						conversionSymbol: ""
					},
					Data: data,
					RateLimit: {},
					HasWarning: false
				}

				heavyRequestInprogress = false
				return fin_response
			} else {
				heavyRequestInprogress = false
				return null
			}
		} catch (error) {
			heavyRequestInprogress = false
			throw new Error(`Request error: ${error}`)
		}

	} else if (path === 'tick') {
		let body = {
			loginSid: loginSid,
			resolution: resolution,
			symbol: symbol,
			session: window.session
		}
		// let r = 1
		// switch (resolution) {
		// 	case '1D':
		// 		r = 1440; break
		// 	case 'W':
		// 		r = 10080; break
		// 	case 'M':
		// 		r = 43200; break
		// 	default:
		// 		r = Number(resolution)
		// }

		let d = await internalRequest('/tvtrader/last', body)
		// /*
		// 	Ask: "110986.85"
		// 	Bid: "110958.86"
		// 	Datetime: "1760461164"
		// 	DatetimeMsc: "1760461164500"
		// 	Digits: "2"
		// 	Last: "0.00"
		// 	Symbol: "BTCUSD"
		// 	Volume: 1317
		// 	VolumeReal: "0"		
		// */
		// if (resolution === '60' || resolution === '1D') return d
		// let offset = 0 // -new Date().getTimezoneOffset() * 60
		// let from = fromTs + offset
		// let to = toTs + offset
		// body = {
		// 	loginSid: loginSid,
		// 	resolution: 1, // resolution,
		// 	from: from,
		// 	to: to,
		// 	symbol: symbol,
		// 	session: window.session
		// }
		// let dd = await internalRequest('/tvtrader/history', body)
		// if (dd.success.length && d.success[0]) {
		// 	const aggregated = aggregateBars(dd.success, resolution, offset)
		// 	d.success[0].Volume = aggregated[aggregated.length - 1].volume
		// }

		// let tz = window.tradingAccountData.ServerTimeZone * 60
		// let offset = -new Date().getTimezoneOffset() * 60 - tz
		/*
			d.success[symbol] = [
				0: 1760525400	datetime in seconds
				1: 112520.26	open
				2: 112571.94	high
				3: 112454.22	low
				4: 112493		close
				5: 1232			volume
				6: 112520.99	ask
				7: 112493		bid
				8: 279.9		spread
				9: 2			digits
				10: "-0.44"		daily change in %

				11: 1760525400	prev bar datetime in seconds
				12: 112520.26	prev bar open
				13: 112571.94	prev bar high
				14: 112454.22	prev bar low
				15: 112493		prev bar close
				16: 1232		prev bar volume

			]
		*/
		// let keys = Object.keys(d.success)
		// for (let i = 0; i < keys.length; i++) {
		// 	let key = keys[i]
		// 	d.success[key][0] = d.success[key][0] - tz
		// 	d.success[key][11] = d.success[key][11] - tz * 1000
		// }
		return d
	}
}

function transformData(data, isMT4) {
	const responseData = {
		Response: "Success",
		Message: "",
		HasWarning: false,
		Type: 100,
		RateLimit: {},
		Data: {
			Cryptos: {
				pairs: [],
				isActive: true,
				isTopTier: true
			},
			Forex: {
				pairs: [],
				isActive: true,
				isTopTier: true
			},
			Shares: {
				pairs: [],
				isActive: true,
				isTopTier: true
			},
			Futures: {
				pairs: [],
				isActive: true,
				isTopTier: true
			},
			Indices: {
				pairs: [],
				isActive: true,
				isTopTier: true
			},
			Metals: {
				pairs: [],
				isActive: true,
				isTopTier: true
			},
			ETFs: {
				pairs: [],
				isActive: true,
				isTopTier: true
			},
			Energies: {
				pairs: [],
				isActive: true,
				isTopTier: true
			},
		}
	}

	data.success.forEach(item => {
		const pair = {
			symbol: item.Symbol,
			description: item.Description,
			digits: Number(item.Digits)
		}
		let p = item.Path.toLowerCase()
		if (isMT4) {
			if (p.includes("crypto")) {
				responseData.Data.Cryptos.pairs.push(pair)
			} else if (p.includes("fx") || p.includes("base")) {
				responseData.Data.Forex.pairs.push(pair)
			} else if (p.includes("shares")) {
				responseData.Data.Shares.pairs.push(pair)
			} else if (p.includes("futures") || p === "oil" || p.includes("indices")) {
				responseData.Data.Futures.pairs.push(pair)
			} else if (p === "cash indices" || p === "jpn") {
				responseData.Data.Indices.pairs.push(pair)
			} else if (p.includes("metal")) {
				responseData.Data.Metals.pairs.push(pair)
			} else if (p.includes("etf")) {
				responseData.Data.ETFs.pairs.push(pair)
			} else if (p.includes("energies") || p.includes("oil products")) {
				responseData.Data.Energies.pairs.push(pair)
			}
		} else { // mt5
			if (p.includes("crypto")) {
				responseData.Data.Cryptos.pairs.push(pair)
			} else if (p.includes("fx")) {
				responseData.Data.Forex.pairs.push(pair)
			} else if (p.includes("shares")) {
				responseData.Data.Shares.pairs.push(pair)
			} else if (p.includes("futures")) {
				responseData.Data.Futures.pairs.push(pair)
			} else if (p.includes("indices")) {
				responseData.Data.Indices.pairs.push(pair)
			} else if (p.includes("metal")) {
				responseData.Data.Metals.pairs.push(pair)
			} else if (p.includes("etf")) {
				responseData.Data.ETFs.pairs.push(pair)
			} else if (p.includes("energies")) {
				responseData.Data.Energies.pairs.push(pair)
			}
		}
	})

	return responseData
}

function transformCategories(data, isMT4) {
	const responseData = new Set()
	data.success.forEach(item => {
		let p = item.Path.toLowerCase()
		if (isMT4) {
			if (p.includes("crypto")) {
				responseData.add('Cryptos')
			} else if (p.includes("fx") || p.includes("base")) {
				responseData.add('Forex')
			} else if (p.includes("shares")) {
				responseData.add('Shares')
			} else if (p.includes("futures") || p === "oil" || p.includes("indices")) {
				responseData.add('Futures')
			} else if (p === "cash indices" || p === "jpn") {
				responseData.add('Indices')
			} else if (p.includes("metal")) {
				responseData.add('Metals')
			} else if (p.includes("etf")) {
				responseData.add('ETFs')
			} else if (p.includes("energies") || p.includes("oil products")) {
				responseData.add('Energies')
			}
		} else { // mt5
			if (p.includes("crypto")) {
				responseData.add('Cryptos')
			} else if (p.includes("fx")) {
				responseData.add('Forex')
			} else if (p.includes("shares")) {
				responseData.add('Shares')
			} else if (p.includes("futures")) {
				responseData.add('Futures')
			} else if (p.includes("indices")) {
				responseData.add('Indices')
			} else if (p.includes("metal")) {
				responseData.add('Metals')
			} else if (p.includes("etf")) {
				responseData.add('ETFs')
			} else if (p.includes("energies")) {
				responseData.add('Energies')
			}
		}
	})
	const uniqueCategories = [...responseData]
	const order = [
		'Forex',
		'Metals',
		'Indices',
		'Energies',
		'Futures',
		'Shares',
		'ETFs',
		'Cryptos'
	]
	uniqueCategories.sort((a, b) => order.indexOf(a) - order.indexOf(b))
	return uniqueCategories
}

