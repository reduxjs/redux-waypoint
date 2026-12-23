import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

// Preload only in the CLI child process. Even the filesystem root appears to be missing.
fs.existsSync = () => false
syncBuiltinESMExports()
