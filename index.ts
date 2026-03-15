import {
  Client,
  Events,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  ChannelType,
  TextChannel,
  Role,
  GuildMember,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
} from "discord.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SETTINGS_DIR = path.join(__dirname, "..", "settings");

if (!fs.existsSync(SETTINGS_DIR)) {
  fs.mkdirSync(SETTINGS_DIR, { recursive: true });
}

interface Settings {
  liczbaChannel: string | null;
  liczbaMsg: string;
  winnerMsg: string;
  podpowiedzMsg: string;
  currentLiczba: number | null;
  reactionWrong: string | null;
  reactionRight: string | null;
  authorizedUsers: string[];
  authorizedRoles: string[];
  currentGuesses: Record<string, number>;
}

function defaultSettings(): Settings {
  return {
    liczbaChannel: null,
    liczbaMsg: "Zgadnij liczbę od 0 do 1000! 🎲",
    winnerMsg: "🏆 {1osoba} zgadł(a) liczbę! 🥈 {2osoba} 🥉 {3osoba}",
    podpowiedzMsg: "💡 Podpowiedź: liczba jest między {min} a {max}!",
    currentLiczba: null,
    reactionWrong: null,
    reactionRight: null,
    authorizedUsers: [],
    authorizedRoles: [],
    currentGuesses: {},
  };
}

function settingsFile(guildId: string): string {
  return path.join(SETTINGS_DIR, `${guildId}.json`);
}

function loadSettings(guildId: string): Settings {
  const file = settingsFile(guildId);
  if (fs.existsSync(file)) {
    const data = JSON.parse(fs.readFileSync(file, "utf-8"));
    return { ...defaultSettings(), ...data };
  }
  return defaultSettings();
}

function saveSettings(guildId: string, settings: Settings) {
  fs.writeFileSync(settingsFile(guildId), JSON.stringify(settings, null, 2));
}

function isAdmin(interaction: ChatInputCommandInteraction): boolean {
  const member = interaction.member;
  if (!member || !(member instanceof GuildMember)) return false;
  return member.permissions.has(PermissionFlagsBits.Administrator);
}

function isAuthorized(interaction: ChatInputCommandInteraction, settings: Settings): boolean {
  if (isAdmin(interaction)) return true;
  const member = interaction.member;
  if (!member || !(member instanceof GuildMember)) return false;
  if (settings.authorizedUsers.includes(interaction.user.id)) return true;
  for (const roleId of settings.authorizedRoles) {
    if (member.roles.cache.has(roleId)) return true;
  }
  return false;
}

const token = process.env["DISCORD_BOT_TOKEN"];

if (!token) {
  throw new Error("DISCORD_BOT_TOKEN environment variable is required.");
}

const commands = [
  new SlashCommandBuilder()
    .setName("nowy-robotnik")
    .setDescription("[ADMIN] Dodaj użytkownika lub rolę do uprawnionych do używania komend bota.")
    .addMentionableOption((opt) =>
      opt
        .setName("uzytkownik")
        .setDescription("Użytkownik lub rola do autoryzacji")
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("set-liczba-msg")
    .setDescription("Ustaw wiadomość wysyłaną z liczbą. Użyj {liczba} jako placeholder.")
    .addStringOption((opt) =>
      opt
        .setName("wiadomosc")
        .setDescription("Treść wiadomości, np. 'Zgadnij liczbę: {liczba}!'")
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("set-liczba-channel")
    .setDescription("Ustaw kanał, na który bot będzie wysyłał liczbę.")
    .addChannelOption((opt) =>
      opt
        .setName("kanal")
        .setDescription("Kanał tekstowy")
        .addChannelTypes(ChannelType.GuildText)
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("liczba")
    .setDescription("Wyślij liczbę (0–1000) na ustawiony kanał i rozpocznij zgadywanie.")
    .addIntegerOption((opt) =>
      opt
        .setName("liczba")
        .setDescription("Liczba od 0 do 1000")
        .setMinValue(0)
        .setMaxValue(1000)
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("zapomnialem-liczby")
    .setDescription("Przypomnij sobie aktualną liczbę (tylko dla Ciebie)."),
  new SlashCommandBuilder()
    .setName("set-winner-msg")
    .setDescription("Ustaw wiadomość zwycięzcy. Użyj {1osoba} {2osoba} {3osoba} {liczba} jako placeholdery.")
    .addStringOption((opt) =>
      opt
        .setName("wiadomosc")
        .setDescription("Treść wiadomości, np. '🏆 {1osoba} wygrał! Liczba to {liczba}! 🥈 {2osoba} 🥉 {3osoba}'")
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("set-podpowiedz-msg")
    .setDescription("Ustaw wiadomość podpowiedzi. Użyj {min} i {max} jako placeholdery.")
    .addStringOption((opt) =>
      opt
        .setName("wiadomosc")
        .setDescription("Treść podpowiedzi, np. 'Liczba jest między {min} a {max}!'")
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("podpowiedz")
    .setDescription("Wyślij podpowiedź z przedziałem liczby na kanał zgadywania.")
    .addIntegerOption((opt) =>
      opt
        .setName("min")
        .setDescription("Minimalna wartość przedziału (0–1000)")
        .setMinValue(0)
        .setMaxValue(1000)
        .setRequired(true)
    )
    .addIntegerOption((opt) =>
      opt
        .setName("max")
        .setDescription("Maksymalna wartość przedziału (0–1000)")
        .setMinValue(0)
        .setMaxValue(1000)
        .setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("set-reaction")
    .setDescription("Ustaw reakcje na złą i dobrą odpowiedź w kanale zgadywania.")
    .addStringOption((opt) =>
      opt
        .setName("wrong")
        .setDescription("Emoji na złą odpowiedź, np. ❌")
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName("right")
        .setDescription("Emoji na dobrą odpowiedź, np. ✅")
        .setRequired(true)
    ),
].map((cmd) => cmd.toJSON());

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
});

client.on(Events.Error, (error) => {
  console.error("Discord client error:", error.message);
});

const rest = new REST({ version: "10" }).setToken(token);

async function registerCommandsInGuild(appId: string, guildId: string, guildName: string) {
  try {
    await rest.put(
      Routes.applicationGuildCommands(appId, guildId),
      { body: commands }
    );
    console.log(`Slash commands registered in guild: ${guildName}`);
  } catch (err) {
    console.error(`Failed to register commands in guild ${guildName}:`, err);
  }
}

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`Bot is ready! Logged in as ${readyClient.user.tag}`);

  try {
    await rest.put(Routes.applicationCommands(readyClient.user.id), { body: [] });
    console.log("Cleared global commands.");
  } catch (err) {
    console.error("Failed to clear global commands:", err);
  }

  for (const guild of readyClient.guilds.cache.values()) {
    await registerCommandsInGuild(readyClient.user.id, guild.id, guild.name);
  }
});

client.on(Events.GuildCreate, async (guild) => {
  const appId = client.application?.id;
  if (!appId) return;
  await registerCommandsInGuild(appId, guild.id, guild.name);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const cmd = interaction as ChatInputCommandInteraction;
  const guildId = cmd.guildId;

  if (!guildId) {
    await cmd.reply({ content: "❌ Ta komenda działa tylko na serwerach.", ephemeral: true });
    return;
  }

  const settings = loadSettings(guildId);

  if (cmd.commandName === "nowy-robotnik") {
    if (!isAdmin(cmd)) {
      await cmd.reply({
        content: "❌ Tylko administratorzy serwera mogą używać tej komendy.",
        ephemeral: true,
      });
      return;
    }

    const mentionable = cmd.options.getMentionable("uzytkownik", true);

    if (mentionable instanceof Role) {
      if (!settings.authorizedRoles.includes(mentionable.id)) {
        settings.authorizedRoles.push(mentionable.id);
        saveSettings(guildId, settings);
      }
      await cmd.reply({
        content: `✅ Rola <@&${mentionable.id}> została dodana do uprawnionych!`,
        ephemeral: true,
      });
    } else if (mentionable instanceof GuildMember) {
      if (!settings.authorizedUsers.includes(mentionable.id)) {
        settings.authorizedUsers.push(mentionable.id);
        saveSettings(guildId, settings);
      }
      await cmd.reply({
        content: `✅ Użytkownik <@${mentionable.id}> został dodany do uprawnionych!`,
        ephemeral: true,
      });
    } else {
      await cmd.reply({ content: "❌ Podaj użytkownika lub rolę.", ephemeral: true });
    }
    return;
  }

  if (!isAuthorized(cmd, settings)) {
    await cmd.reply({
      content: "❌ Nie masz uprawnień do używania komend bota. Poproś administratora o dostęp przez `/nowy-robotnik`.",
      ephemeral: true,
    });
    return;
  }

  if (cmd.commandName === "zapomnialem-liczby") {
    if (settings.currentLiczba === null) {
      await cmd.reply({ content: "❌ Nie ma aktualnie żadnej aktywnej liczby.", ephemeral: true });
      return;
    }
    await cmd.reply({
      content: `Jak mogłeś... liczba to **${settings.currentLiczba}**`,
      ephemeral: true,
    });
    return;
  }

  if (cmd.commandName === "set-liczba-msg") {
    const msg = cmd.options.getString("wiadomosc", true);
    settings.liczbaMsg = msg;
    saveSettings(guildId, settings);
    await cmd.reply({ content: `✅ Wiadomość z liczbą ustawiona:\n> ${msg}`, ephemeral: true });
    return;
  }

  if (cmd.commandName === "set-winner-msg") {
    const msg = cmd.options.getString("wiadomosc", true);
    settings.winnerMsg = msg;
    saveSettings(guildId, settings);
    await cmd.reply({ content: `✅ Wiadomość dla zwycięzcy ustawiona:\n> ${msg}`, ephemeral: true });
    return;
  }

  if (cmd.commandName === "set-podpowiedz-msg") {
    const msg = cmd.options.getString("wiadomosc", true);
    settings.podpowiedzMsg = msg;
    saveSettings(guildId, settings);
    await cmd.reply({ content: `✅ Wiadomość podpowiedzi ustawiona:\n> ${msg}`, ephemeral: true });
    return;
  }

  if (cmd.commandName === "set-liczba-channel") {
    const channel = cmd.options.getChannel("kanal", true);
    settings.liczbaChannel = channel.id;
    saveSettings(guildId, settings);
    await cmd.reply({ content: `✅ Kanał ustawiony na <#${channel.id}>`, ephemeral: true });
    return;
  }

  if (cmd.commandName === "liczba") {
    if (!settings.liczbaChannel) {
      await cmd.reply({
        content: "❌ Najpierw ustaw kanał za pomocą `/set-liczba-channel`.",
        ephemeral: true,
      });
      return;
    }

    const number = cmd.options.getInteger("liczba", true);
    settings.currentLiczba = number;
    settings.currentGuesses = {};
    saveSettings(guildId, settings);

    const channel = await client.channels.fetch(settings.liczbaChannel);
    if (!channel || !(channel instanceof TextChannel)) {
      await cmd.reply({ content: "❌ Nie mogę znaleźć ustawionego kanału.", ephemeral: true });
      return;
    }

    const msgText = settings.liczbaMsg.replace("{liczba}", String(number));
    await channel.send(msgText);
    await cmd.reply({ content: `✅ Wiadomość wysłana na <#${channel.id}>!`, ephemeral: true });
    return;
  }

  if (cmd.commandName === "set-reaction") {
    const wrong = cmd.options.getString("wrong", true);
    const right = cmd.options.getString("right", true);
    settings.reactionWrong = wrong;
    settings.reactionRight = right;
    saveSettings(guildId, settings);
    await cmd.reply({
      content: `✅ Reakcje ustawione! Zła odpowiedź: ${wrong} | Dobra odpowiedź: ${right}`,
      ephemeral: true,
    });
    return;
  }

  if (cmd.commandName === "podpowiedz") {
    if (!settings.liczbaChannel) {
      await cmd.reply({
        content: "❌ Najpierw ustaw kanał za pomocą `/set-liczba-channel`.",
        ephemeral: true,
      });
      return;
    }

    if (settings.currentLiczba === null) {
      await cmd.reply({
        content: "❌ Nie ma aktywnej liczby do zgadnięcia. Użyj najpierw `/liczba`.",
        ephemeral: true,
      });
      return;
    }

    const min = cmd.options.getInteger("min", true);
    const max = cmd.options.getInteger("max", true);

    if (min > max) {
      await cmd.reply({
        content: "❌ Wartość `min` nie może być większa niż `max`.",
        ephemeral: true,
      });
      return;
    }

    const channel = await client.channels.fetch(settings.liczbaChannel);
    if (!channel || !(channel instanceof TextChannel)) {
      await cmd.reply({ content: "❌ Nie mogę znaleźć ustawionego kanału.", ephemeral: true });
      return;
    }

    const hintText = settings.podpowiedzMsg
      .replace("{min}", String(min))
      .replace("{max}", String(max));

    await channel.send(hintText);
    await cmd.reply({ content: `✅ Podpowiedź wysłana na <#${channel.id}>!`, ephemeral: true });
    return;
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;

  if (message.content.toLowerCase() === "kto jest super") {
    await message.reply("kitdzia");
    return;
  }

  if (!message.guildId) return;

  const settings = loadSettings(message.guildId);

  if (
    settings.currentLiczba !== null &&
    settings.liczbaChannel &&
    message.channelId === settings.liczbaChannel
  ) {
    const guess = parseInt(message.content.trim(), 10);
    if (!isNaN(guess)) {
      const userId = message.author.id;
      const liczba = settings.currentLiczba;

      const prevBest = settings.currentGuesses[userId];
      const prevDiff = prevBest !== undefined ? Math.abs(prevBest - liczba) : Infinity;
      const newDiff = Math.abs(guess - liczba);
      if (newDiff < prevDiff) {
        settings.currentGuesses[userId] = guess;
      }

      if (guess === liczba) {
        if (settings.reactionRight) {
          try { await message.react(settings.reactionRight); } catch {}
        }

        const sorted = Object.entries(settings.currentGuesses)
          .map(([uid, g]) => ({ uid, diff: Math.abs(g - liczba) }))
          .sort((a, b) => a.diff - b.diff);

        const place = (idx: number) => {
          const entry = sorted[idx];
          return entry ? `<@${entry.uid}>` : "-";
        };

        const winText = settings.winnerMsg
          .replace(/\{1osoba\}/g, place(0))
          .replace(/\{2osoba\}/g, place(1))
          .replace(/\{3osoba\}/g, place(2))
          .replace(/\{user\}/g, `<@${userId}>`)
          .replace(/\{liczba\}/g, String(liczba));

        settings.currentLiczba = null;
        settings.currentGuesses = {};
        saveSettings(message.guildId, settings);
        await message.reply(winText);
      } else {
        saveSettings(message.guildId, settings);
        if (settings.reactionWrong) {
          try { await message.react(settings.reactionWrong); } catch {}
        }
      }
    }
  }
});

client.login(token);
