# Security

## Reporting a problem

Please do not open a public issue for a security problem.

Report it through GitHub's private vulnerability reporting: open the
**Security** tab of this repository and choose **Report a vulnerability**.
Only the maintainers can read such a report.

Say what you found, how to reproduce it, and which version you used. You
will get an answer in the report itself. Once a fix is released, the report
is published with credit to you, unless you ask otherwise.

Only the newest released version gets security fixes.

## What this package does and does not do

It may help to know what is in scope.

- The package is screens that run in a browser. It never talks to a social
  network. It calls the host's own server through the client object the
  host passes in.
- It reads and stores no keys, tokens or passwords. The built-in HTTP client
  sends the cookies of the same site and nothing else.
- The only thing it stores in the browser is the person's own unfinished
  post, under a key the host can change or switch off.
- Text from people, networks and the server is drawn as text, never as
  markup. Links are followed only when they start with `https://`, and they
  open with `rel="noopener noreferrer"`.
- It uses no `eval` and no inline scripts, so it works under a strict
  content security policy.
- The published package has no install scripts and no runtime dependencies
  besides React.

Checking who may post, to which account and how often is the job of the
host's server. A problem there is not a problem in this package, but we are
glad to hear when the screens make such a mistake easier to make.
