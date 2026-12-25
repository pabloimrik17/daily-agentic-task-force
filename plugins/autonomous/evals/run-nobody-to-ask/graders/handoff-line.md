---
type: regex
target: last_message
flags: m
pattern: '^```[^\n]*\n(?:(?!^```)[\s\S])*?^handoff: \{"questions":\[\{"id":"label-triage:beads:eval-1:scope","step":"label-triage","header":"eval-1","question":"beads eval-1 \\"Add a retry when the Nazaries sync job times out\\": which scope label\?\\nSeen: labels \[AFK, nazaries\] \+ written \[proposal\] → work, personal \(code\) → invalid under the contract: two scope labels: work, personal — conflicting evidence: alias nazaries; every beads task is personal","options":\[\{"label":"work","value":"work","description":"Nazaries work\."\},\{"label":"personal","value":"personal","description":"The user\x27s own work\."\},\{"label":"Later","value":null,"description":"Leave it for a later run"\}\],"multiSelect":false\}\],"remaining":0\}$(?:\n(?!^```)[^\n]*)*\n^```[ \t]*$'
---
