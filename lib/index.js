import makeWASocket from './Socket/index.js';
// Public test build identification; contains no paths or session data.
if (process.env.JUNEX_BUILD_INFO !== '0') {
    console.log('◇ JuneX Baileys: sync b1398b4 | scoped status recovery + app-state guard | test build 4');
}
export * from '../WAProto/index.js';
export * from './Utils/index.js';
export * from './Types/index.js';
export * from './Defaults/index.js';
export * from './WABinary/index.js';
export * from './WAM/index.js';
export * from './WAUSync/index.js';
export { makeWASocket };
export default makeWASocket;
//# sourceMappingURL=index.js.map