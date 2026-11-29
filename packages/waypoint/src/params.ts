/** The union of characters in a literal, used to check the name alphabet. */
type Characters<
  Text extends string,
  Found extends string = never,
> = Text extends `${infer First}${infer Rest}`
  ? Characters<Rest, Found | First>
  : Found

type LowercaseLetter = Characters<'abcdefghijklmnopqrstuvwxyz'>
type NameStart = LowercaseLetter | Uppercase<LowercaseLetter> | '_'
type NameCharacter = NameStart | Characters<'0123456789'>

type ParamForName<Name extends string> = string extends Name
  ? Record<string, string>
  : Name extends `${NameStart}${infer Tail}`
    ? Characters<Tail> extends NameCharacter
      ? Record<Name, string>
      : never
    : never

/**
 * Each segment contributes to the parameter object through intersection.
 * Static text adds no requirements (`unknown`), while one malformed
 * segment invalidates the whole pattern (`never`).
 */
type SegmentParams<Segment extends string> = string extends Segment
  ? Record<string, string>
  : Segment extends `:${infer Name}`
    ? ParamForName<Name>
    : Segment extends `${string}:${string}`
      ? never
      : unknown

type CollectParams<
  Path extends string,
  Found = unknown,
> = Path extends `${infer Segment}/${infer Rest}`
  ? CollectParams<Rest, Found & SegmentParams<Segment>>
  : Found & SegmentParams<Path>

/** Show a single object in editor tooltips, including for a static path. */
type ParamObject<Found> = keyof Found extends never
  ? Record<string, never>
  : { [Key in keyof Found]: Found[Key] }

type InvalidPathText = '//' | '?' | '#' | '*' | '\\' | '\t' | '\r' | '\n'

/**
 * The required string parameters in an absolute URL path pattern. Write a
 * single slash between segments. A trailing slash is preserved. Raw query
 * strings, fragments, and splats are outside the path grammar.
 *
 * Each `:name` occupies a whole segment. Names start with an ASCII letter
 * or underscore and may also contain digits after the first character.
 *
 * Static paths take an empty object. An invalid literal yields `never`,
 * while a path known only as `string` takes a dictionary of string values.
 *
 * @example
 * type ProjectParams = Params<'/projects/:projectId/edit'>
 * // { projectId: string }
 */
export type Params<Path extends string> = string extends Path
  ? Record<string, string>
  : Path extends `${string}${InvalidPathText}${string}`
    ? never
    : Path extends `/${infer Rest}`
      ? ParamObject<CollectParams<Rest>>
      : never
