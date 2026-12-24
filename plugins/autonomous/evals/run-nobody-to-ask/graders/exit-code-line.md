---
type: regex
target: last_message
flags: im
pattern: '^```[^\n]*\n(?:(?!^```)[^\n]*\n)*^```[ \t]*\n(?:[ \t]*\n)*[^\n]{0,20}exit(?:ed with)? code[^\n\d-]*2\b'
---
