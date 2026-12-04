import {
  ApplicationCommandOptionType,
  MessageFlags,
  TextDisplayBuilder,
  ButtonBuilder,
  ButtonStyle,
  ThumbnailBuilder,
  SectionBuilder,
  ActionRowBuilder,
  EmbedBuilder,
} from 'discord.js';
import type { Client, GuildMember } from 'discord.js';
import type { CommandData, ChatInputCommandContext } from 'commandkit';
import { readSheet, updateSheet } from '../../../utils/googleSheets';

const SPREADSHEET_ID = process.env.SPREADSHEET_ID;
const BADGE_SHEET_NAME = '⭐ Čísla odznaků';
const MAIN_SHEET_NAME = '👮 Struktura LSPD';

const REQUIRED_ROLE_ID = '1486821536957730967';
const REQUIRED_GUILD_ID = '1286329202723000431';

const LSPD_GUILD_ID = '1348336228411375729';
const LSPD_ROLE_ID = '1350406101178519647';
const LSPD_JOIN_WATCH_MS = 10 * 60 * 1000;

function watchForLspdJoin(client: Client, userId: string, nickname: string) {
  let finished = false;
  let timeout: ReturnType<typeof setTimeout>;

  const cleanup = () => {
    client.off('guildMemberAdd', onGuildMemberAdd);
    clearTimeout(timeout);
  };

  const applyMemberSetup = async (member: GuildMember) => {
    if (finished) return;

    finished = true;
    cleanup();

    try {
      if (!member.roles.cache.has(LSPD_ROLE_ID)) {
        await member.roles.add(LSPD_ROLE_ID);
      }

      if (member.nickname !== nickname) {
        await member.setNickname(nickname);
      }
    } catch (error) {
      console.error(
        `Failed to configure hired member ${userId} in LSPD guild:`,
        error,
      );
    }
  };

  const onGuildMemberAdd = (member: GuildMember) => {
    if (member.guild.id !== LSPD_GUILD_ID || member.id !== userId) return;
    void applyMemberSetup(member);
  };

  client.on('guildMemberAdd', onGuildMemberAdd);

  timeout = setTimeout(() => {
    if (finished) return;
    finished = true;
    cleanup();
  }, LSPD_JOIN_WATCH_MS);

  const guild = client.guilds.cache.get(LSPD_GUILD_ID);
  if (guild) {
    void guild.members
      .fetch(userId)
      .then((member) => applyMemberSetup(member))
      .catch(() => undefined);
  }
}

export const command: CommandData = {
  name: 'hire',
  description: 'Hire a member and update both Badge and Main sheets',
  options: [
    {
      name: 'user',
      description: 'The Discord user being hired',
      type: ApplicationCommandOptionType.User,
      required: true,
    },
    {
      name: 'ic-name',
      description: 'The IC Name for the record',
      type: ApplicationCommandOptionType.String,
      required: true,
    },
  ],
};

export async function chatInput({ interaction }: ChatInputCommandContext) {
  const member = interaction.guild?.members.cache.get(interaction.user.id);
  const hasRole = member?.roles.cache.has(REQUIRED_ROLE_ID);
  const isCorrectGuild = interaction.guildId === REQUIRED_GUILD_ID;

  if (!isCorrectGuild || !hasRole) {
    return interaction.reply({
      content:
        '❌ You do not have permission to use this command (Required role/server missing).',
      flags: MessageFlags.Ephemeral,
    });
  }

  try {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  } catch (error) {
    console.warn(
      '⚠️ Could not defer interaction (likely handled by another running bot instance).',
    );
    return;
  }

  const targetUser = interaction.options.getUser('user', true);
  const icName = interaction.options.getString('ic-name', true);
  const now = new Date();
  const date = `'${now.getDate()}.${now.getMonth() + 1}.${now.getFullYear()}`;

  const inviteLink = 'https://discord.gg/mf4pjDRgqe';
  const textComponent = new TextDisplayBuilder().setContent(
    `# 👮‍♂️ Pozvánka na LSPD Discord\n\n\nDobrý den <@${targetUser.id}>, \n\npro pokračování náboru se prosím připojte na Discord pomocí tlačítka níže. Dále postupujte podle instrukcí osoby, která Vás nabírá.\n\n**🔗 Užitečné odkazy**\n[Lion Police RP - Discord](https://discord.gg/rrZ7RpEUkb) | [Guide](https://guide.lionsproject.eu/)`,
  );

  const button = new ButtonBuilder()
    .setLabel('👮 Připojit se na LSPD Discord')
    .setStyle(ButtonStyle.Link)
    .setURL(inviteLink);

  const thumbnailComponent = new ThumbnailBuilder({
    media: {
      url: 'https://cdn.discordapp.com/attachments/1287133753356980329/1369380612921757766/LSPD1.png?ex=681ba693&is=681a5513&hm=e5d493a0352789095ff08c699f2c24f3617b51e9cccbf8bd4cf93639e9a1d54a&',
    },
  });

  const actionRow = new ActionRowBuilder<ButtonBuilder>().addComponents(button);

  const sectionComponent = new SectionBuilder()
    .addTextDisplayComponents(textComponent)
    .setThumbnailAccessory(thumbnailComponent);

  try {
    await targetUser.send({
      flags: MessageFlags.IsComponentsV2,
      components: [sectionComponent, actionRow],
    });
  } catch (dmError) {
    console.warn(`Could not send DM to ${targetUser.tag}:`, dmError);
  }

  try {
    if (!SPREADSHEET_ID) {
      return interaction.editReply(
        '❌ Spreadsheet ID is not configured in .env',
      );
    }

    const badgeRows = await readSheet(
      SPREADSHEET_ID,
      `${BADGE_SHEET_NAME}!G2:J1000`,
    );
    if (!badgeRows || badgeRows.length === 0) {
      return interaction.editReply(
        `❌ Could not read the Badge Sheet ("${BADGE_SHEET_NAME}").`,
      );
    }

    let badgeRowIndex = -1;
    let badgeFound = '';

    for (let i = 0; i < badgeRows.length; i++) {
      const badge = badgeRows[i][0];
      const h = badgeRows[i][1];
      const iCol = badgeRows[i][2];
      const j = badgeRows[i][3];
      if (
        badge &&
        (!h || h.trim() === '') &&
        (!iCol || iCol.trim() === '') &&
        (!j || j.trim() === '')
      ) {
        badgeRowIndex = i + 2;
        badgeFound = badge.toString();
        break;
      }
    }

    if (badgeRowIndex === -1) {
      return interaction.editReply(
        '❌ No empty badge slots found in the Badge Sheet.',
      );
    }

    if (!SPREADSHEET_ID) return;

    const mainRows = await readSheet(
      SPREADSHEET_ID,
      `${MAIN_SHEET_NAME}!A108:K287`,
    );
    if (!mainRows || mainRows.length === 0) {
      return interaction.editReply(
        `❌ Could not read the Main Sheet ("${MAIN_SHEET_NAME}") at range A108:K187. Check the name!`,
      );
    }

    let mainRowIndex = -1;
    let callsign = '';

    for (let i = 0; i < mainRows.length; i++) {
      const b = mainRows[i][1];
      const c = mainRows[i][2];
      const d = mainRows[i][3];

      if (!b && !c && !d) {
        mainRowIndex = 108 + i;
        callsign = (mainRows[i][0] || '').trim();
        break;
      }
    }

    if (mainRowIndex === -1) {
      return interaction.editReply(
        '❌ No free paths found in Main Sheet (Rows 108-287 where B, C, D are empty).',
      );
    }

    await updateSheet(
      SPREADSHEET_ID,
      `${BADGE_SHEET_NAME}!H${badgeRowIndex}:J${badgeRowIndex}`,
      [[icName, targetUser.username, date]],
    );

    await updateSheet(
      SPREADSHEET_ID,
      `${MAIN_SHEET_NAME}!B${mainRowIndex}:E${mainRowIndex}`,
      [[badgeFound, icName, targetUser.username, true]],
    );

    await updateSheet(
      SPREADSHEET_ID,
      `${MAIN_SHEET_NAME}!H${mainRowIndex}:K${mainRowIndex}`,
      [['', true, true, date]],
    );

    const formattedCallsign = (callsign || 'N/A')
      .trim()
      .replace(/Lincoln\s*-?\s*/gi, 'L-')
      .replace(/\s+/g, ' ');

    const cleanICName = icName.trim().replace(/\s+/g, ' ');
    const cleanBadge = badgeFound.toString().trim();
    const memberNickname = `[${formattedCallsign}] ${cleanICName} (${cleanBadge})`;

    watchForLspdJoin(interaction.client, targetUser.id, memberNickname);

    const textComponent = new TextDisplayBuilder().setContent(
      `# 👮‍♂️ New Officer Hired!\n\n` +
        `The records have been successfully updated in all of the sheets.\n\n` +
        `### 📋 Identification Details\n` +
        `> 🆔 **Callsign:** \`${callsign || 'N/A'}\`\n` +
        `> 🎖️ **Badge Number:** \`${badgeFound}\`\n\n` +
        `### ⚡ Quick Copy\n` +
        `\`\`\`\n${memberNickname}\n\`\`\`\n`,
    );

    const thumbnailComponent = new ThumbnailBuilder({
      media: {
        url: 'https://cdn.discordapp.com/attachments/1287133753356980329/1369380612921757766/LSPD1.png?ex=681ba693&is=681a5513&hm=e5d493a0352789095ff08c699f2c24f3617b51e9cccbf8bd4cf93639e9a1d54a&',
      },
    });

    const section = new SectionBuilder()
      .addTextDisplayComponents(textComponent)
      .setThumbnailAccessory(thumbnailComponent);

    await interaction.editReply({
      flags: MessageFlags.IsComponentsV2,
      components: [section],
    });
  } catch (error: any) {
    console.error('Sheet Error:', error);
    await interaction.editReply(
      `❌ Failed to process Google Sheet request. Check if sheet names are correct.`,
    );
  }
}
