// Une pagination incomplète ne doit jamais être interprétée comme une absence.
async function fetchReactionUsers(reaction) {
  const ids = new Set();
  let after;
  for (let page = 0; page < 1000; page++) {
    const users = await reaction.users.fetch({ limit: 100, ...(after ? { after } : {}) });
    for (const user of users.values()) if (!user.bot) ids.add(user.id);
    if (users.size < 100) return ids;
    const next = [...users.keys()].reduce((max, id) => !max || BigInt(id) > BigInt(max) ? id : max, null);
    if (!next || (after && BigInt(next) <= BigInt(after))) throw new Error('Pagination des réactions bloquée.');
    after = next;
  }
  throw new Error('Pagination des réactions incomplète.');
}
module.exports = { fetchReactionUsers };
