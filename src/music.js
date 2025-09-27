import {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  NoSubscriberBehavior,
  VoiceConnectionStatus,
  entersState,
} from "@discordjs/voice";
import ytdl from "ytdl-core";

function makeTrack(url, requestedBy) {
  return { url, title: null, requestedBy };
}

export function createMusicController({ defaultVolume = 0.3 } = {}) {
  const queues = new Map(); // guildId -> { connection, player, tracks: [], channelId }

  function getOrCreateQueue(guildId) {
    let q = queues.get(guildId);
    if (!q) {
      q = {
        connection: null,
        player: createAudioPlayer({
          behaviors: { noSubscriber: NoSubscriberBehavior.Pause },
        }),
        tracks: [],
        channelId: null,
      };
      q.player.on(AudioPlayerStatus.Idle, () => {
        q.tracks.shift();
        if (q.tracks.length > 0) playCurrent(guildId);
        else cleanup(guildId);
      });
      queues.set(guildId, q);
    }
    return q;
  }

  async function connectTo(guild, channel) {
    const q = getOrCreateQueue(guild.id);
    q.connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: guild.id,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
    });
    q.channelId = channel.id;
    await entersState(q.connection, VoiceConnectionStatus.Ready, 30_000);
    q.connection.subscribe(q.player);
    return q;
  }

  function playCurrent(guildId) {
    const q = queues.get(guildId);
    if (!q || q.tracks.length === 0) return;
    const track = q.tracks[0];
    const stream = ytdl(track.url, {
      filter: "audioonly",
      quality: "highestaudio",
      highWaterMark: 1 << 25,
      dlChunkSize: 0,
    });
    const resource = createAudioResource(stream, { inlineVolume: true });
    resource.volume.setVolume(defaultVolume);
    q.player.play(resource);
  }

  function cleanup(guildId) {
    const q = queues.get(guildId);
    if (!q) return;
    try {
      q.player.stop();
    } catch {}
    try {
      q.connection?.destroy();
    } catch {}
    queues.delete(guildId);
  }

  return {
    async play(guildId, voiceChannel, url, user) {
      if (!ytdl.validateURL(url))
        return {
          ok: false,
          message: "Proporcioná una **URL válida** de YouTube.",
        };
      const guild = voiceChannel.guild;
      const q = getOrCreateQueue(guildId);
      if (!q.connection) await connectTo(guild, voiceChannel);
      q.tracks.push(makeTrack(url, { id: user.id, tag: user.tag }));
      if (q.tracks.length === 1) {
        playCurrent(guildId);
        return { ok: true, message: `▶️ Reproduciendo ahora: ${url}` };
      } else {
        return {
          ok: true,
          message: `➕ Agregado a la cola (#${q.tracks.length}): ${url}`,
        };
      }
    },
    skip(guildId) {
      const q = queues.get(guildId);
      if (!q || q.tracks.length === 0)
        return { ok: false, message: "No hay nada para saltar." };
      q.player.stop(true);
      return { ok: true, message: "⏭️ Saltado." };
    },
    stop(guildId) {
      const q = queues.get(guildId);
      if (!q) return { ok: false, message: "No hay reproducción activa." };
      cleanup(guildId);
      return { ok: true, message: "⏹️ Detenido y desconectado." };
    },
    getQueue(guildId) {
      return queues.get(guildId);
    },
  };
}
