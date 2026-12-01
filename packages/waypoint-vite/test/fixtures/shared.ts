export function title(value: string) {
  return 'Project ' + value
}

export function indexSelector() {
  return { heading: title('index') }
}

export function Index() {
  return title('index')
}
