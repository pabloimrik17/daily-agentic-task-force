---
type: regex
target: last_message
flags: m
pattern: '^```[^\n]*\n(?:(?!^```)[\s\S])*?^outcome: wait$(?:\n(?!^```)[^\n]*)*\n^```[ \t]*$'
---
