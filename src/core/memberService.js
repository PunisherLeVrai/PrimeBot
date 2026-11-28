// Mutualisation des lectures complètes par serveur. Aucun cache partiel en secours.
const states = new WeakMap();
const TTL = 60_000;

async function fetchMembers(guild) {
  let state = states.get(guild);
  if (!state) {
    state = { until: 0, blockedUntil: 0, pending: null };
    states.set(guild, state);
  }
  if (state.pending) return state.pending;
  if (Date.now() < state.blockedUntil) {
    throw new Error('Discord limite les requêtes membres. Réessaie dans quelques instants.');
  }
  if (Date.now() < state.until && guild.members.cache.size === guild.memberCount) {
    return guild.members.cache;
  }
  state.pending = Promise.resolve().then(async () => {
    try {
      const members = await guild.members.fetch();
      if (Number.isInteger(guild.memberCount) && members.size !== guild.memberCount) {
        throw new Error('Liste des membres incomplète. Opération annulée.');
      }
      state.until = Date.now() + TTL;
      return members;
    } catch (error) {
      state.until = 0;
      const seconds = Number(error.retry_after ?? error.data?.retry_after ?? 0);
      const match = String(error.message).match(/retry after\s+([\d.]+)\s+seconds/i);
      state.blockedUntil = Date.now() + Math.max(60_000, seconds * 1000 || 0, Number(match?.[1] || 0) * 1000);
      console.error('[PRIME][MEMBERS]', guild.id, error);
      throw new Error('Lecture des membres indisponible. Opération annulée ; réessaie dans une minute.');
    } finally {
      state.pending = null;
    }
  });
  return state.pending;
}

module.exports = { fetchMembers };
