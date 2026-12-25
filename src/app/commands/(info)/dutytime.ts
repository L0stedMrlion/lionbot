import type { ChatInputCommandContext, CommandData } from 'commandkit';
import {
  ActionRowBuilder,
  ApplicationCommandOptionType,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  ContainerBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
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

export const command: CommandData = {
  name: 'dutytime',
  description: 'Shows LSPD and SAHP duty statistics',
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
  return new ContainerBuilder()
    .setAccentColor(0xed4245)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
}

function buildDutyPanel(report: DutyReport, selected: DutyPeriod, disabled = false) {
  const characters = report.characters
    .map((character) => {
      const name = safeText(character.fullname || 'Unknown character');
      const rank = safeText(character.jobLabel || character.job || 'Unknown rank');
      return `> **${name}** - ${rank}`;
    })
    .join('\n');

  const stats = report.statistics;
  const content =
    '# 👮 LSPD Duty Statistics\n' +
    `**Officer:** ${safeText(report.characters[0]?.fullname || 'Unknown')}\n` +
    `**Status:** ${report.active ? '🟢 Currently on duty' : '⚫ Off duty'}\n\n` +
    '### Character(s)\n' +
    (characters || '> No character details available') +
    '\n\n' +
    `### 📊 ${report.periodLabel}\n` +
    `> **Total duty:** \`${formatDutyDuration(stats.totalSeconds)}\`\n` +
    `> **Shifts:** \`${Number(stats.shiftCount)}\`\n` +
    `> **Average shift:** \`${formatDutyDuration(stats.averageSeconds)}\`\n` +
    `> **Longest shift:** \`${formatDutyDuration(stats.longestSeconds)}\`` +
    (report.active
      ? '\n\n> ℹ️ The currently active shift is not included until it is closed.'
      : '');

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...periods.map((period) =>
      new ButtonBuilder()
        .setCustomId(`dutytime:${period.id}`)
        .setLabel(period.label)
        .setStyle(selected === period.id ? ButtonStyle.Primary : ButtonStyle.Secondary)
        .setDisabled(disabled),
    ),
  );

  return new ContainerBuilder()
    .setAccentColor(0x1f8b4c)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(content))
    .addSeparatorComponents(
      new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small),
    )
    .addActionRowComponents(row);
}

export async function chatInput({ interaction }: ChatInputCommandContext) {
  const target = interaction.options.getUser('user') ?? interaction.user;

  await interaction.deferReply({
    flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
  });

  try {
    const characters = await getDutyCharacters(target.id);

    if (!characters.length) {
      await interaction.editReply({
        components: [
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
      components: [buildDutyPanel(report, selectedPeriod)],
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

      await component.deferUpdate();

      try {
        selectedPeriod = period;
        report = await getDutyReport(characters, selectedPeriod);
        await interaction.editReply({
          components: [buildDutyPanel(report, selectedPeriod)],
          allowedMentions: { parse: [] },
        });
      } catch {
        await interaction.editReply({
          components: [
            buildStatusPanel('Unable to load duty statistics. Please try again later.'),
          ],
        });
        collector.stop();
      }
    });

    collector.on('end', async () => {
      await interaction
        .editReply({
          components: [buildDutyPanel(report, selectedPeriod, true)],
          allowedMentions: { parse: [] },
        })
        .catch(() => undefined);
    });
  } catch (error) {
    console.error('[DutyTime] Failed to load duty statistics:', error);
    await interaction.editReply({
      components: [
        buildStatusPanel('Unable to load duty statistics. Please try again later.'),
      ],
    });
  }
}
