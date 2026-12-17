import makeWASocket from './Socket/index'

// Public test build identification; contains no paths or session data.
if (process.env.JUNEX_BUILD_INFO !== '0') {
	console.log('◇ JuneX Baileys: sync b1398b4 | scoped status recovery + app-state guard | test build 4')
}

export * from '../WAProto/index.js'
export * from './Utils/index'
export * from './Types/index'
export * from './Defaults/index'
export * from './WABinary/index'
export * from './WAM/index'
export * from './WAUSync/index'

export type WASocket = ReturnType<typeof makeWASocket>
export { makeWASocket }
export default makeWASocket
