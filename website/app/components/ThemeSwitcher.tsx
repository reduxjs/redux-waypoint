export default function ThemeSwitcher({ theme }: { theme: string }) {
  return (
    <label className="theme">
      <select
        aria-label="Color theme"
        defaultValue={theme}
        onChange={(event) => {
          const value = event.currentTarget.value
          document.documentElement.dataset.theme = value
          const lifetime = value === 'system' ? 0 : 31536000
          document.cookie = `waypoint-theme=${value}; Path=/; Max-Age=${lifetime}; SameSite=Lax`
        }}
      >
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  )
}
