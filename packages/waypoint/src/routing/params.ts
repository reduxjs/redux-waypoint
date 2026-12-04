/** The union of characters in a literal, used to check the name alphabet. */
type Characters<Text extends string, Found extends string = never> = Text extends `${infer First}${infer Rest}`
  ? Characters<Rest, Found | First>
  : Found

type LowercaseLetter = Characters<'abcdefghijklmnopqrstuvwxyz'>
type NameStart = LowercaseLetter | Uppercase<LowercaseLetter> | '_'
type NameCharacter = NameStart | Characters<'0123456789'>

/**
 * Turn the text after a colon into one required property. For `"id2"`, the
 * first letter is a valid start and both remaining characters belong to the
 * name alphabet, so the result is `{ id2: string }`. An invalid name yields
 * `never`. A name known only as `string` needs a dictionary because its key
 * will only be available at runtime.
 */
type ParamForName<Name extends string> = string extends Name
  ? Record<string, string>
  : Name extends `${NameStart}${infer Tail}`
    ? Characters<Tail> extends NameCharacter
      ? Record<Name, string>
      : never
    : never

type Dot = '.' | '%2e' | '%2E'

/** URL parsers resolve whole dot segments away, even when their dots are percent-encoded. */
type DotSegment = Dot | `${Dot}${Dot}`

/** Text that is malformed as a static segment: a dot segment, or text containing `:` or `*`. */
type MalformedSegment = DotSegment | `${string}:${string}` | `${string}*${string}`

/**
 * Classify one segment for CollectParams. A named segment gets its property
 * from ParamForName. Static text contributes `unknown`, which leaves the
 * accumulated properties intact. A malformed segment contributes `never`,
 * which makes the entire intersection invalid.
 */
type SegmentParams<Segment extends string> = string extends Segment
  ? Record<string, string>
  : Segment extends `:${infer Name}`
    ? ParamForName<Name>
    : Segment extends MalformedSegment
      ? never
      : unknown

/**
 * Walk the path one slash at a time. Each recursive call carries the
 * requirements collected so far in `Found`. An intersection means the
 * caller must supply every named parameter. For `:user/posts/:post`,
 * `Found` starts as `unknown`, gains `{ user: string }`, passes through
 * `posts` unchanged, and finally gains `{ post: string }`. A lone `*` is
 * accepted only as the final segment. Elsewhere it reaches SegmentParams,
 * which rejects it.
 */
type CollectParams<Path extends string, Found = unknown> = Path extends `${infer Segment}/${infer Rest}`
  ? CollectParams<Rest, Found & SegmentParams<Segment>>
  : Path extends '*'
    ? Found & Record<'*', string>
    : Found & SegmentParams<Path>

/** Present the collected intersection as one object, or require an empty object when a static path adds no keys. */
type ParamObject<Found> = keyof Found extends never ? Record<string, never> : { [Key in keyof Found]: Found[Key] }

/** Text outside the path grammar: empty segments, query and fragment delimiters, backslashes, tabs, and line breaks. */
type InvalidPathText = '//' | '?' | '#' | '\\' | '\t' | '\r' | '\n'

/**
 * The required string parameters in an absolute URL path pattern. Write a single slash between
 * segments. A trailing slash is preserved. Raw query strings and fragments are outside the path
 * grammar. Static dot segments are invalid, including percent-encoded spellings of `.` and `..`.
 *
 * Each `:name` occupies a whole segment. Names start with an ASCII letter or underscore and may also
 * contain digits after the first character. A single `*` may occupy the final segment. Its required
 * `'*'` property holds the slash-joined remainder, including an empty string when no segments remain.
 *
 * Static paths take an empty object. Literals that violate the segment grammar yield `never`. A path
 * known only as `string` takes a dictionary of string values. The runtime parser validates percent
 * escapes, UTF-8, and raw Unicode in static segments. For example, `Params<'/bad%/:id'>` infers
 * `{ id: string }`, but interpolation and matching both reject that pattern.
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
