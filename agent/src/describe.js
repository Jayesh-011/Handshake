// Turns a proposal into short text for the dialog that the developer sees.

// Removes invisible control characters. They could hide or fake parts of the dialog.
const clean = (text) => text.replace(/[^\P{C}\n]/gu, '');
// Later lines are indented, so text from an agent cannot look like a change of its own.
const indent = (text) => clean(text).replaceAll('\n', '\n      ');
const json = (value) => clean(JSON.stringify(value ?? null));

function describeChange(contract, change) {
  if (change.kind === 'decision') {
    const { action, title, text } = change;
    const old = contract.decisions.find((d) => d.title.toLowerCase() === title.toLowerCase());
    const name = `Decision "${indent(title)}"`;
    if (action === 'remove') return [`- ${name}`];
    if (!old) return [`+ ${name}`, `    ${indent(text)}`];
    return [`~ ${name}`, `    was: ${indent(old.text)}`, `    now: ${indent(text)}`];
  }

  const { action, method, path } = change;
  const old = contract.endpoints.find((e) => e.method === method && e.path === path);
  const name = clean(`${method} ${path}`);
  if (action === 'remove') return [`- ${name}`];
  const parts = ['request', 'response'].flatMap((part) => {
    const [was, now] = [json(old?.[part]), json(change[part])];
    if (old && was !== now) return [`    ${part} was: ${was}`, `    ${part} now: ${now}`];
    return now === 'null' ? [] : [`    ${part}: ${now}`];
  });
  return [`${old ? '~' : '+'} ${name}`, ...parts];
}

// "+" is new, "~" is changed and "-" is removed.
export function describeProposal(contract, { reason, changes }) {
  const lines = changes.flatMap((change) => describeChange(contract, change));
  return [`Reason: ${indent(reason)}`, '', ...lines].join('\n');
}

// Text from an agent on one line, for the dialog.
export const oneLine = (text) => clean(text).replace(/\s+/g, ' ').trim();

// One line with the names only, for the dialog. Claude Code cuts longer dialog texts.
export function listChanges(changes) {
  const names = changes.map(({ action, title, method, path }) => {
    const name = title ? `"${title.slice(0, 40)}"` : `${method} ${path.slice(0, 40)}`;
    return clean(action === 'remove' ? `REMOVE ${name}` : name).replaceAll('\n', ' ');
  });
  const left = names.length - 4;
  return names.slice(0, 4).join(', ') + (left > 0 ? ` and ${left} more` : '');
}
