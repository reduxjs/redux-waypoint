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

/** Browsers resolve `.` and `..` even when the dots are written as `%2e`. */
type DotSegment = Dot | `${Dot}${Dot}`

/** A static segment can't be a dot segment or include the characters reserved for params and splats. */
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
 * Build up `Found` one segment at a time. For `:user/posts/:post`, `:user` adds a required `user` property,
 * `posts` adds nothing, and `:post` adds `post`. A final `*` adds the splat property. `SegmentParams` rejects a
 * splat anywhere else.
 */
type CollectParams<Path extends string, Found = unknown> = Path extends `${infer Segment}/${infer Rest}`
  ? CollectParams<Rest, Found & SegmentParams<Segment>>
  : Path extends '*'
    ? Found & Record<'*', string>
    : Found & SegmentParams<Path>

/** Present the collected intersection as one object, or require an empty object when a static path adds no keys. */
type ParamObject<Found> = keyof Found extends never ? Record<string, never> : { [Key in keyof Found]: Found[Key] }

/** Reject empty interior segments and characters that don't belong in a path pattern. */
type InvalidPathText = '//' | '?' | '#' | '\\' | '\t' | '\r' | '\n'

/**
 * Infer the string params for an absolute path pattern. Use one slash between segments. Trailing slashes are
 * significant. Queries, fragments, and static dot segments (including percent-encoded dots) aren't valid
 * patterns.
 *
 * Each `:name` takes a whole segment. Start the name with an ASCII letter or underscore. Digits are allowed
 * after the first character. A final `*` adds a required `'*'` property with the remaining segments joined by
 * `/`, or an empty string if there are none.
 *
 * A static pattern takes an empty object. Invalid literal patterns give `never`. If the path is only known as
 * `string`, its params are a string dictionary. Matching and interpolation also check percent escapes, UTF-8,
 * and raw Unicode at runtime. For example, both reject `'/bad%/:id'` even though the type infers
 * `{ id: string }`.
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
