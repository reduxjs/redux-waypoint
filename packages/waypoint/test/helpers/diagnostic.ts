/** Extract the message from the private symbol property without importing a package implementation type. */
export type DiagnosticReason<Problem> = Problem[keyof Problem]
