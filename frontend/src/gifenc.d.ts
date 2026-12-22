declare module 'gifenc' {
  export type RgbColor = [number, number, number]
  export type RgbaColor = [number, number, number, number]
  export type PaletteColor = RgbColor | RgbaColor
  export type QuantizeFormat = 'rgb565' | 'rgb444' | 'rgba4444'

  export interface QuantizeOptions {
    format?: QuantizeFormat
    oneBitAlpha?: boolean | number
    clearAlpha?: boolean
    clearAlphaThreshold?: number
    clearAlphaColor?: number
    useSqrt?: boolean
  }

  export interface GifEncoderOptions {
    auto?: boolean
    initialCapacity?: number
  }

  export interface WriteFrameOptions {
    palette?: PaletteColor[] | null
    first?: boolean
    transparent?: boolean
    transparentIndex?: number
    delay?: number
    repeat?: number
    colorDepth?: number
    dispose?: number
  }

  export interface GifStream {
    reset(): void
    finish(): void
    bytes(): Uint8Array
    bytesView(): Uint8Array
    writeHeader(): void
    writeFrame(index: Uint8Array, width: number, height: number, opts?: WriteFrameOptions): void
  }

  export function GIFEncoder(opts?: GifEncoderOptions): GifStream
  export function quantize(
    rgba: Uint8Array | Uint8ClampedArray,
    maxColors: number,
    options?: QuantizeOptions
  ): PaletteColor[]
  export function applyPalette(
    rgba: Uint8Array | Uint8ClampedArray,
    palette: readonly PaletteColor[],
    format?: QuantizeFormat
  ): Uint8Array
  export function nearestColorIndex(palette: readonly PaletteColor[], pixel: PaletteColor): number
}
