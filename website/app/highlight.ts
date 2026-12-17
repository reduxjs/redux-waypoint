/** The walkthroughs and Markdown fences share the same token colors in both themes. */
export const codeStyle = {
  themes: { light: 'github-light-default', dark: 'github-dark-default' },
  defaultColor: false,
  colorReplacements: {
    '#cf222e': '#613192',
    '#8250df': '#5440b0',
    '#953800': '#943830',
    '#ff7b72': '#d5baff',
  },
} as const
