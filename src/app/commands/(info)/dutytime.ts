import type { ChatInputCommandContext, CommandData } from 'commandkit';
import {
  ActionRowBuilder,
  ApplicationCommandOptionType,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  MessageFlags,
  escapeMarkdown,
} from 'discord.js';
import {
  formatDutyDuration,
  getDutyCharacters,
  getDutyReport,
  type DutyPeriod,
  type DutyReport,
} from '../../../services/dutyStatistics';

const periods: { id: DutyPeriod; label: string }[] = [
  { id: '30d', label: 'Last 30 Days' },
  { id: 'month', label: 'This Month' },
  { id: 'year', label: 'This Year' },
  { id: 'all', label: 'All Time' },
];

const departmentStyles: Record<string, { label: string; color: number }> = {
  police: { label: 'PD', color: 0x3498db },
  ambulance: { label: 'EMS', color: 0xe74c3c },
  fire: { label: 'FD', color: 0x992d22 },
};

export const command: CommandData = {
  name: 'dutytime',
  description: 'Shows LSPD, FD and EMS duty statistics',
  integration_types: [0],
  contexts: [0],
  options: [
    {
      name: 'user',
      description: 'Member whose duty statistics you want to view',
      type: ApplicationCommandOptionType.User,
      required: false,
    },
  ],
};

function safeText(value: string) {
  return escapeMarkdown(value).replace(/@/g, '@\u200b');
}

function buildStatusPanel(content: string) {
  return new EmbedBuilder().setColor(0xed4245).setDescription(content);
}

function getDepartment(report: DutyReport) {
  const job = report.characters.find((character) => character.job)?.job?.toLowerCase();
  return departmentStyles[job ?? ''] ?? { label: 'Public Safety', color: 0x5865f2 };
}

function buildDutyEmbed(report: DutyReport) {
  const character = report.characters.find((entry) => entry.fullname);
  const department = getDepartment(report);
  const rank = character?.jobLabel || character?.job || 'Unknown rank';
  const stats = report.statistics;

  const embed = new EmbedBuilder()
    .setColor(department.color)
    .setTitle(`${department.label} Duty Statistics`)
    .addFields(
      { name: 'Name', value: safeText(character?.fullname || 'Unknown'), inline: true },
      { name: 'Rank', value: safeText(rank), inline: true },
      {
        name: 'Status',
        value: report.active ? '🟢 Currently on duty' : '⚫ Off duty',
        inline: true,
      },
      { name: 'Total Duty', value: `\`${formatDutyDuration(stats.totalSeconds)}\``, inline: true },
      { name: 'Shifts', value: `\`${Number(stats.shiftCount)}\``, inline: true },
      {
        name: 'Average Shift',
        value: `\`${formatDutyDuration(stats.averageSeconds)}\``,
        inline: true,
      },
      {
        name: 'Longest Shift',
        value: `\`${formatDutyDuration(stats.longestSeconds)}\``,
        inline: true,
      },
    );

  if (report.active) {
    embed.setFooter({ text: 'The currently active shift is not included until it is closed.' });
  }

  return embed;
}

function buildPeriodRow(selected: DutyPeriod, disabled = false) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...periods.map((period) =>
      new ButtonBuilder()
        .setCustomId(`dutytime:${period.id}`)
        .setLabel(period.label)
        .setStyle(selected === period.id ? ButtonStyle.Primary : ButtonStyle.Secondary)
        .setDisabled(disabled),
    ),
  );
}

export async function chatInput({ interaction }: ChatInputCommandContext) {
  const selectedUser = interaction.options.getUser('user');
  const target = selectedUser ?? interaction.user;
  const isPublic = selectedUser !== null;

  await interaction.deferReply(
    isPublic ? {} : { flags: MessageFlags.Ephemeral },
  );

  try {
    const characters = await getDutyCharacters(target.id);

    if (!characters.length) {
      await interaction.editReply({
        embeds: [
          buildStatusPanel(
            target.id === interaction.user.id
              ? 'Your character is not synchronized yet. Please join the game so LionBot can synchronize your Discord account.'
              : 'This member is not synchronized yet. They must join the game so LionBot can synchronize their Discord account.',
          ),
        ],
      });
      return;
    }

    let selectedPeriod: DutyPeriod = 'all';
    let report = await getDutyReport(characters, selectedPeriod);

    await interaction.editReply({
      embeds: [buildDutyEmbed(report)],
      components: [buildPeriodRow(selectedPeriod)],
      allowedMentions: { parse: [] },
    });

    const message = await interaction.fetchReply();
    const collector = message.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 5 * 60 * 1000,
      filter: (component) => component.user.id === interaction.user.id,
    });

    collector.on('collect', async (component) => {
      const period = component.customId.replace('dutytime:', '') as DutyPeriod;
      if (!periods.some((entry) => entry.id === period)) {
        await component.deferUpdate();
        return;
      }

      try {
        selectedPeriod = period;
        report = await getDutyReport(characters, selectedPeriod);

        if (isPublic) {
          await component.message.reply({
            embeds: [buildDutyEmbed(report)],
            allowedMentions: { parse: [] },
          });
          await component.update({
            components: [buildPeriodRow(selectedPeriod)],
          });
        } else {
          await component.update({
            embeds: [buildDutyEmbed(report)],
            components: [buildPeriodRow(selectedPeriod)],
            allowedMentions: { parse: [] },
          });
        }
      } catch {
        if (isPublic) {
          await component.reply({
            embeds: [
              buildStatusPanel('Unable to load duty statistics. Please try again later.'),
            ],
            flags: MessageFlags.Ephemeral,
          });
        } else {
          await component.update({
            embeds: [
              buildStatusPanel('Unable to load duty statistics. Please try again later.'),
            ],
            components: [],
          });
        }
        collector.stop();
      }
    });

    collector.on('end', async () => {
      await interaction
        .editReply({
          components: [buildPeriodRow(selectedPeriod, true)],
        })
        .catch(() => undefined);
    });
  } catch (error) {
    console.error('[DutyTime] Failed to load duty statistics:', error);
    await interaction.editReply({
      embeds: [buildStatusPanel('Unable to load duty statistics. Please try again later.')],
      components: [],
    });
  }
}
