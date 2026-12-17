export declare const crc32: (data: Buffer) => number;
export type ZipEntry = {
    name: string;
    data: Buffer;
};
/**
 * Build a ZIP archive with STORE (uncompressed) entries.
 * The result is a standard ZIP readable by any unzip implementation.
 */
export declare const createZip: (entries: ZipEntry[]) => Buffer;
//# sourceMappingURL=zip.d.ts.map