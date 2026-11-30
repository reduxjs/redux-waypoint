/** Compare declaration shapes for these sample values. This experiment specifies no runtime encoding. */
export type Wire<Value> = Value extends Date
  ? Date
  : Value extends Uint8Array
    ? Uint8Array
    : Value extends Uint16Array
      ? Uint16Array
      : Value extends Promise<infer Inner>
        ? Promise<Wire<Inner>>
        : Value extends object
          ? { [Key in keyof Value]: Wire<Value[Key]> }
          : Value

/** Declaration-only witness for a possible producer-side type transformation. */
export declare function structural<Value>(value: Value): Wire<Value>
