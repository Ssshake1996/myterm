# Third-party notices

MML response rules use [RE2JS](https://github.com/le0pard/re2js) 2.10.0. The dependency includes its MIT license.

## Playwright MCP and Model Context Protocol SDK

Browser discovery uses Microsoft Playwright MCP 0.0.83 (Apache-2.0, https://github.com/microsoft/playwright-mcp) and Model Context Protocol TypeScript SDK 1.25.2 (MIT, https://github.com/modelcontextprotocol/typescript-sdk). Their npm dependencies retain the upstream license files. The plugin uses the SDK in-memory transport; no upstream hosted model is configured by this integration.

## Bundled internal browser

The package includes Chromium Headless Shell and the supporting browser files downloaded by the pinned `playwright-core` version. Platform directories under `browser/runtime/` retain the upstream license files, including `LICENSE.headless_shell` inside the browser directory. `runtime.json` identifies the Playwright version and packaged files. These files are redistributed unmodified; Playwright is licensed under Apache-2.0 and Chromium and its bundled components retain their upstream licenses.

## Catppuccin

The terminal background, foreground and semantic colors are adapted from
Catppuccin Latte and Mocha: https://github.com/catppuccin/catppuccin.
Some light-theme accents are darkened for text contrast. This is an adaptation,
not an official Catppuccin port. Original ANSI colors remain independent.

MIT License

Copyright (c) 2021 Catppuccin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## tough-cookie

API Cookie handling uses tough-cookie 6.0.0 (https://github.com/salesforce/tough-cookie).

Copyright (c) 2015, Salesforce.com, Inc.
All rights reserved.

Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.

3. Neither the name of Salesforce.com nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## iconv-lite

SSH legacy input encoding uses iconv-lite 0.7.3: https://github.com/pillarjs/iconv-lite.

MIT License

Copyright (c) 2011 Alexander Shtuchkin

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the following conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE
LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION
WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Windows desktop runtime

The plugin bundles FlaUI.Core 5.0.0, FlaUI.UIA3 5.0.0 and Interop.UIAutomationClient 10.19041.0. Their upstream MIT license texts and original copyright notices are distributed verbatim as `desktop/runtime/flaui.core-LICENSE.txt`, `flaui.uia3-LICENSE.txt`, and `interop.uiautomationclient-LICENSE.txt`. Versions and upstream package SHA256 values are pinned in the repository's `desktop/dependencies.json`.
