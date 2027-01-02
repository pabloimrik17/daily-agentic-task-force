# Title of a silent agent in a real Rex

Checked on 2027-01-01 with Rex 1.0.1 (API revision 31), for task 3.1.

The Rex adapter's `observe` ran against two scratch terminals. The foreground
program was a small script, accepted as the agent through the configured binary.
It reported no status and set its own title on demand. Every
`program_status` answer was `{"records":[]}`.

| Title | Set by                                         | Observed                                |
| ----- | ---------------------------------------------- | --------------------------------------- |
| other | the shell, before it was replaced by the agent | open, busy, state unknown               |
| `✳ x` | the agent                                      | open, not busy, `silent: "not-working"` |
| `◐ x` | the agent                                      | open, busy, no `silent` field           |
| `x`   | the agent                                      | open, busy, state unknown               |
| `✳ x` | the shell, before it started the agent         | open, busy, state unknown               |

- In the first row the title's owner had the foreground's pid and the shell's
  name: the shell had replaced itself with the agent. Comparing the name as well
  as the pid is what rejects that title.
- In the last row the owner had another pid than the foreground.
- Both terminals were closed afterwards, and `observe` read each as `gone`.
