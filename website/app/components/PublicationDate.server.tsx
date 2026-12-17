const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

/** Display the author's calendar date even if the offset puts publication on a different day in UTC. */
export default function PublicationDate({ publishedAt }: { publishedAt: string }) {
  return <time dateTime={publishedAt}>{date.format(new Date(publishedAt.slice(0, 10)))}</time>
}
