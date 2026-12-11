// Test-process-only clock control. The production server contains no test commands.
let shift = 0;
const realNow = Date.now.bind(Date);
Date.now = () => realNow() + shift;
process.on('message', (m) => {
  if (m?.type === 'testAdvance') { shift += m.ms; process.send?.({ type: 'clock', id: m.id, now: Date.now() }); }
});
