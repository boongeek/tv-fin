import { makeApiRequest } from './helpers.js'

const channelToSubscription = new Map()
const intervals = {}
const unsubscribes = {}

const updateMessage = (data, full) => {
	const {
		type: eventTypeStr,
		symbol: symbol,
		time: tradeTimeStr,
		price: tradePriceStr,
		open: open,
		high: high,
		low: low,
		volume: volumeStr,
	} = data

	const tradePrice = parseFloat(tradePriceStr)
	const tradeTime = parseInt(tradeTimeStr) * 1000
	const volume = parseFloat(volumeStr)
	const channelString = `${eventTypeStr}~OneRoyal~${symbol}`
	const subscriptionItem = channelToSubscription.get(channelString)
	if (subscriptionItem === undefined) return

	const lastBar = subscriptionItem.lastBar
	let nextBarTime = getNextBarTime(lastBar.time, eventTypeStr)

	let bar, pre
	if (tradeTime >= nextBarTime) {
		// console.log('tradeTime >= nextBarTime', tradeTime, nextBarTime)
		// first we need to update the prev last bar
		//..
		if (full[11]) {
			pre = {
				time: lastBar.time,
				open: full[12],
				high: full[13],
				low: full[14],
				close: full[15],
				volume: full[16],
			}
			subscriptionItem.lastBar = pre
			subscriptionItem.handlers.forEach((handler) => handler.callback(pre))
			// console.log('update pre bar', pre, full)
		}
		// and only then we can add a new bar
		//..
		bar = {
			time: nextBarTime,
			open: tradePrice,
			high: tradePrice,
			low: tradePrice,
			close: tradePrice,
			volume: volume
		}
	} else {
		// console.log('tradeTime < nextBarTime', tradeTime, nextBarTime)
		bar = {
			...lastBar,
			time: lastBar.time,
			open: open,
			high: high, // Math.max(lastBar.high, tradePrice),
			low: low, // Math.min(lastBar.low, tradePrice),
			close: tradePrice,
			volume: volume
		}
	}
	subscriptionItem.lastBar = bar
	subscriptionItem.handlers.forEach((handler) => handler.callback(bar))
	// console.log('update last bar', bar, full)
}

export function getNextBarTime(barTime, resolution) {
	let resInMs = 0
	switch (resolution) {
		case '1D':
			resInMs = 1000*60*60*24;
			break
		// case '1W':
		// 	resInMinutes = 10080;
		// 	break
		// case '1M':
		// 	const dt = new Date(barTime)
		// 	dt.setMonth(dt.getMonth() + 1)
		// 	let diff = dt - new Date(barTime)
		// 	resInMinutes = ~~(diff / (60 * 1000))
		// 	break
		default:
			resInMs = parseInt(resolution, 10) * 1000 * 60
	}
	return barTime + resInMs
}

function timeStringToTodayDate(timeStr) {
	if (!/^\d{4}$/.test(timeStr)) {
		throw new Error("Wront time format. Expected 'HHMM'.")
	}
	const hours = parseInt(timeStr.slice(0, 2), 10)
	const minutes = parseInt(timeStr.slice(2), 10)
	const now = new Date()
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes)
	return today
}

export function inSession(session) {
	if (session === '24x7') return true
	let ss = session.split('|')
	let dt = new Date()
	let wd = dt.getDay() + 1
	let s = ss.find(x => x.split(':')[1] == wd)
	if (s) {
		s = s.split(':')[0]
		let oc = s.split('-')
		let ot = timeStringToTodayDate(oc[0])
		let ct = timeStringToTodayDate(oc[1])
		if (dt >= ot && dt < ct) {
			return true
		}
	}
	return false
}

function minutesToTimeString(minutes_string) {
  const totalMinutes = parseInt(minutes_string, 10)
  const hours = Math.floor(totalMinutes / 60)
  const mins = totalMinutes % 60
  const timeString = `${hours.toString().padStart(2, '0')}${mins.toString().padStart(2, '0')}`
  return timeString
}

export function getSessions(symbol) {
	let sessions = []
	if (symbol?.SessionsQuotes?.length) {
		symbol.SessionsQuotes.map((s, i) => {
			if (s.length) {
				let ss = s[0]
				let open = ss.Open
				let close = ss.Close
				let day = i + 1
				let session = `${minutesToTimeString(open)}-${minutesToTimeString(close)}:${day}`
				sessions.push(session)
			}
		})
	}
	return sessions.join('|')
}

let unsubscribeLastPrices = () => {}
export function subscribeOnStream(
	symbolInfo,
	resolution,
	onRealtimeCallback,
	subscriberUID,
	onResetCacheNeededCallback,
	lastBar
) {
	const channelString = `${resolution}~OneRoyal~${symbolInfo.full_name}`
	const handler = {
		id: subscriberUID,
		callback: onRealtimeCallback,
	}
	let subscriptionItem = channelToSubscription.get(channelString)
	if (subscriptionItem) {
		subscriptionItem.handlers.push(handler)
		return
	}
	subscriptionItem = {
		subscriberUID,
		resolution,
		lastBar,
		handlers: [handler],
	}
	channelToSubscription.set(channelString, subscriptionItem)
	const subRequest = {
		action: 'SubAdd',
		subs: [channelString]
	}

	// intervals[channelString] = setInterval(async () => {
		let sessions = getSessions(window.currentSymbol)
		if (!inSession(sessions) || window.connectionLost || !subscriptionItem?.lastBar?.time) {
			return
		}

		window.currentResolution = resolution
		window.lastBarTime = subscriptionItem.lastBar.time

		unsubscribes[channelString] = subscribePrice('WL', async (data) => {
			if (!data) return
			/*
				data[symbolInfo.full_name] = [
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
				]
			*/
			let d = data[symbolInfo.full_name]
			if (d && tvWidget.activeChart().symbol() === symbolInfo.full_name) {
				const price = d[7]
				const volume = d[5]
				window.currentPrice = price
				window.currentPriceBid = d[7]
				window.currentPriceAsk = d[6]

				for (const channel of subRequest.subs) {
					const [type, exchange, symbol] = channel.split('~')
					const update = {
						type: type,
						exchange: exchange,
						symbol: symbol,
						time: d[0], // now,
						price: price,
						open: d[1],
						high: d[2],
						low: d[3],
						volume: volume,
					}
					updateMessage(update, d)
				}

				if (!window.currentRecord?.ApiData) {
					$('span.bid-price').text(window.currentPriceBid)
					$('span.ask-price').text(window.currentPriceAsk)
					if (window.orderLinePrice && $('input[name="order-type"]').attr('data-value') === 'buy') {
						window.orderLinePrice.setPrice(window.currentPriceAsk)
						window.orderLinePrice.setText(`MARKET BUY at ${window.currentPriceBid}`)
						emitPrice('OP', window.currentPriceAsk)
					} else if (window.orderLinePrice && $('input[name="order-type"]').attr('data-value') === 'sell') {
						window.orderLinePrice.setPrice(window.currentPriceBid)
						window.orderLinePrice.setText(`MARKET SELL at ${window.currentPriceBid}`)
						emitPrice('OP', window.currentPriceBid)
					} else if (window.orderLinePrice) {
						window.orderLinePrice._onMovingCallback()
					}
				}

			}
		})
	// }, 300)
}

const channels = {
	OP: new Set(),
	SL: new Set(),
	TP: new Set(),
	VOL: new Set(),
	SP: new Set(),
	WL: new Set(),
}

export function emitPrice(channel, price, id = null) {
	channels[channel].forEach(cb => cb(price, id))
}

export function subscribePrice(channel, cb) {
	channels[channel].add(cb)
	return () => channels[channel].delete(cb)
}

export function unsubscribeFromStream(subscriberUID) {
	for (const channelString of channelToSubscription.keys()) {
		const subscriptionItem = channelToSubscription.get(channelString)
		const handlerIndex = subscriptionItem.handlers.findIndex(
			(handler) => handler.id === subscriberUID
		)
		if (handlerIndex !== -1) {
			subscriptionItem.handlers.splice(handlerIndex, 1)
			if (subscriptionItem.handlers.length === 0) {
				channelToSubscription.delete(channelString)
				unsubscribes[channelString]()
				// clearInterval(intervals[channelString])
				break
			}
		}
	}
}