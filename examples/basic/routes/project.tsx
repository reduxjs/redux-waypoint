export default function Project({ params }: { params: Readonly<Record<string, string>> }) {
  return <h2>Project {params.projectId}</h2>
}
