export const MML_SCHEMA = {
  type: 'object', additionalProperties: false,
  description: 'MML response-format settings, not a vendor adapter. Replaces this section; {} restores RETCODE/END defaults. Match device documentation before use. End/code/notification rules apply to complete newline-terminated lines. codePattern capture group 1 is the result code.',
  properties: {
    template: { type: 'string', enum: ['retcode-end', 'custom'] },
    endPrompt: { type: 'string', description: 'Optional exact standalone ready prompt, e.g. NE>. Takes precedence over endPattern and can end a response without a trailing newline. Use only when the device guarantees this boundary' },
    endPattern: { type: 'string', description: 'End-of-response line regex of 1-256 characters; default ^\\s*---\\s*END\\s*$' },
    codePattern: { type: 'string', description: 'Result line regex; capture group 1 is the code. Empty means completion can be known but business success remains unknown' },
    successCodes: { type: 'array', items: { type: 'string' }, description: '1-16 exact successful result codes of up to 64 characters each; default ["0"]' },
    notificationPattern: { type: 'string', description: 'Optional whole notification-line classifier. Matching lines stay in raw output but are excluded from command result parsing' },
    pagerPattern: { type: 'string', description: 'Optional interactive pager prompt regex; yields mml_input_required. Read the prompt, then use remote_terminal_input to continue' },
    terminator: { type: 'string', description: 'Required command suffix, default ;. Never appended automatically. Empty disables the check' },
    lineEnding: { type: 'string', enum: ['cr', 'lf', 'crlf'], description: 'SSH Enter sequence. Telnet uses telnet.lineEnding for NVT conversion' },
    timeoutSeconds: { type: 'number', description: 'Response deadline, integer 1-300 seconds, default 30. Timeout means unconfirmed, not failure or retry' },
  },
};
