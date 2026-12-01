// This is a response-format template, not a claim of vendor compatibility.
export const MML_DEFAULTS = Object.freeze({
  template: 'retcode-end',
  endPrompt: '',
  endPattern: '^\\s*---\\s*END\\s*$',
  codePattern: '^\\s*RETCODE\\s*=\\s*([^\\s,;]+)',
  successCodes: ['0'],
  notificationPattern: '',
  pagerPattern: '',
  terminator: ';',
  lineEnding: 'cr',
  timeoutSeconds: 30,
});

export function mmlConfig(value = {}) { return { ...MML_DEFAULTS, ...value }; }

export const compileMmlPattern = (engine, source) => engine.compile(source, engine.CASE_INSENSITIVE);

export function validateMml(environment, engine) {
  const errors = [], value = environment.mml;
  if (environment.commandMode !== undefined && !['cli', 'mml'].includes(environment.commandMode)) errors.push('commandMode must be cli or mml');
  if (environment.commandMode === 'mml' && !['ssh', 'telnet'].includes(environment.transport ?? 'ssh')) errors.push('MML command mode requires SSH or Telnet');
  if (environment.commandMode === 'mml' && environment.shell && environment.shell !== 'server-default') errors.push('MML uses the device CLI and requires shell=server-default');
  if (value === undefined) return errors;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [...errors, 'mml must be an object'];
  for (const key of Object.keys(value)) if (!Object.hasOwn(MML_DEFAULTS, key)) errors.push(`mml.${key} is not supported`);
  const config = mmlConfig(value);
  if (!['retcode-end', 'custom'].includes(config.template)) errors.push('mml.template must be retcode-end or custom');
  if (typeof config.endPrompt !== 'string' || config.endPrompt.length > 128 || /[\r\n]/.test(config.endPrompt) || (config.endPrompt && !config.endPrompt.trim())) errors.push('mml.endPrompt must be a single literal device prompt of up to 128 characters, or empty');
  for (const key of ['endPattern', 'codePattern', 'notificationPattern', 'pagerPattern']) {
    const pattern = config[key];
    if (typeof pattern !== 'string' || pattern.length > 256 || (key === 'endPattern' && !pattern)) errors.push(`mml.${key} must be a pattern of 1-256 characters (only endPattern is mandatory)`);
    else if (pattern && engine) {
      try {
        const compiled = compileMmlPattern(engine, pattern);
        if (compiled.test('')) errors.push('mml.' + key + ' must not match empty output');
        if (key === 'codePattern' && !compiled.groupCount()) errors.push('mml.codePattern requires a capture group for the device return code');
      } catch { errors.push('mml.' + key + ' must be a valid RE2 expression'); }
    }
  }
  if (!Array.isArray(config.successCodes) || config.successCodes.length < 1 || config.successCodes.length > 16 || config.successCodes.some(code => typeof code !== 'string' || !code || code.length > 64)) errors.push('mml.successCodes must contain 1-16 non-empty strings of up to 64 characters');
  if (typeof config.terminator !== 'string' || config.terminator.length > 8 || /[\x00-\x20\x7f]/.test(config.terminator)) errors.push('mml.terminator must be empty or up to 8 non-whitespace printable characters');
  if (!['cr', 'lf', 'crlf'].includes(config.lineEnding)) errors.push('mml.lineEnding must be cr, lf or crlf');
  if (!Number.isInteger(config.timeoutSeconds) || config.timeoutSeconds < 1 || config.timeoutSeconds > 300) errors.push('mml.timeoutSeconds must be an integer 1-300');
  return errors;
}
