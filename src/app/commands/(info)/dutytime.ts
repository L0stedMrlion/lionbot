import type { ChatInputCommandContext, CommandData } from 'commandkit';
import {
  ActionRowBuilder,
  ApplicationCommandOptionType,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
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

const departmentStyles: Record<string, { label: string; color: number; logo: string }> = {
  police: {
    label: 'LSPD',
    color: 3434176,
    logo: 'https://cdn.discordapp.com/attachments/1287133753356980329/1369380612921757766/LSPD1.png',
  },
  ambulance: {
    label: 'EMS',
    color: 14035755,
    logo: 'https://r2.fivemanage.com/zlqBQerSIEakQVh7POEZe/ems(3).png',
  },
  firedept: {
    label: 'Fire Department',
    color: 12389645,
    logo: 'https://r2.fivemanage.com/zlqBQerSIEakQVh7POEZe/lsfd_logo(2).png',
  },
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

function getDepartment(report: DutyReport) {
  const job = report.characters[0]?.job?.toLowerCase();
  return departmentStyles[job ?? ''] ?? {
    label: 'Public Safety',
    color: 0x5865f2,
    logo: 'https://cdn.discordapp.com/icons/1370049967023980594/f16aacba1b59dcef72fca7cb450ed827.webp?size=1024',
  };
}

function buildDutyContainer(report: DutyReport, selectedPeriod: DutyPeriod, disabled = false, showControls = true) {
  const character = report.characters.find((entry) => entry.fullname);
  const department = getDepartment(report);
  const rank = character?.jobLabel || character?.job || 'Unknown rank';
  const stats = report.statistics;

  const header = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `# ${department.label} Duty Statistics\n` +
        `**${safeText(character?.fullname || 'Unknown')}**\n` +
        `*${safeText(rank)}*`,
      ),
    )
    .setThumbnailAccessory(
      new ThumbnailBuilder().setURL(department.logo),
    );

  const status = new TextDisplayBuilder().setContent(
    '### Duty Status\n' +
    `> ${report.active ? '🟢 Currently on duty' : '⚫ Off duty'}`,
  );

  const statistics = new TextDisplayBuilder().setContent(
    `### 📊 ${report.periodLabel}\n` +
    `> **Total duty:** \`${(Number(stats.totalSeconds || 0) / 3600).toFixed(1)} hours\`\n` +
    `> **Shifts:** \`${Number(stats.shiftCount)}\`\n` +
    `> **Average shift:** \`${formatDutyDuration(stats.averageSeconds)}\`\n` +
    `> **Longest shift:** \`${formatDutyDuration(stats.longestSeconds)}\`` +
    (report.active
      ? '\n\n-# The currently active shift is not included until it is closed.'
      : ''),
  );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...periods.map((period) =>
      new ButtonBuilder()
        .setCustomId(`dutytime:${period.id}`)
        .setLabel(period.label)
        .setStyle(selectedPeriod === period.id ? ButtonStyle.Primary : ButtonStyle.Secondary)
        .setDisabled(disabled),
    ),
  );

  const container = new ContainerBuilder()
    .setAccentColor(department.color)
    .addSectionComponents(header)
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(status)
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(statistics);

  if (showControls) {
    container.addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    );
    container.addActionRowComponents(row);
  }

  return container;
}

function buildStatusContainer(content: string, color = 0xed4245) {
  return new ContainerBuilder()
    .setAccentColor(color)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(content));
}

function buildLoadingContainer(period: DutyPeriod, color: number) {
  const label = periods.find((entry) => entry.id === period)?.label ?? period;

  return new ContainerBuilder()
    .setAccentColor(color)
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## ⏳ Loading ${label}\nPlease wait while the duty statistics are being prepared...`,
      ),
    );
}

function buildCharacterContainer(character: DutyReport['characters'][number], index: number, disabled = false) {
  const job = character.job?.toLowerCase() ?? '';
  const department = departmentStyles[job] ?? {
    label: 'Public Safety',
    color: 0x5865f2,
    logo: 'https://cdn.discordapp.com/icons/1370049967023980594/f16aacba1b59dcef72fca7cb450ed827.webp?size=1024',
  };
  const rank = character.jobLabel || character.job || 'Unknown rank';
  const header = new SectionBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `# ${department.label}\n**${safeText(character.fullname || 'Unknown')}**\n*${safeText(rank)}*`,
      ),
    )
    .setThumbnailAccessory(new ThumbnailBuilder().setURL(department.logo));

  const status = new TextDisplayBuilder().setContent(
    `> ${Number(character.active) === 1 ? '🟢 Currently on duty' : '⚫ Off duty'}\n\nSelect a period to view this character's duty statistics.`,
  );

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    ...periods.map((period) =>
      new ButtonBuilder()
        .setCustomId(`dutytime:${index}:${period.id}`)
        .setLabel(period.label)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled),
    ),
  );

  return new ContainerBuilder()
    .setAccentColor(department.color)
    .addSectionComponents(header)
    .addSeparatorComponents(
      new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
    )
    .addTextDisplayComponents(status)
    .addActionRowComponents(row);
}

export async function chatInput({ interaction }: ChatInputCommandContext) {
  const target = interaction.options.getUser('user') ?? interaction.user;

  await interaction.deferReply();

  try {
    const characters = await getDutyCharacters(target.id);

    if (!characters.length) {
      await interaction.editReply({
        flags: MessageFlags.IsComponentsV2,
        components: [
          buildStatusContainer(
            target.id === interaction.user.id
              ? '## Character not synchronized\nJoin the game and go on duty to synchronize your character. Changes will appear immediately.'
              : '## Member not synchronized\nThey just need to join the game and go on duty to synchronize their character. Changes will appear immediately.',
          ),
        ],
      });
      return;
    }

    await interaction.editReply({
      flags: MessageFlags.IsComponentsV2,
      components: characters.map((character, index) => buildCharacterContainer(character, index)),
      allowedMentions: { parse: [] },
    });

    const message = await interaction.fetchReply();
    const collector = message.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: 5 * 60 * 1000,
      filter: (component) => component.user.id === interaction.user.id,
    });

    collector.on('collect', async (component) => {
      const [, characterIndexValue, periodValue] = component.customId.split(':');
      const characterIndex = Number(characterIndexValue);
      const period = periodValue as DutyPeriod;

      if (
        !Number.isInteger(characterIndex) ||
        characterIndex < 0 ||
        characterIndex >= characters.length ||
        !periods.some((entry) => entry.id === period)
      ) {
        await component.deferUpdate();
        return;
      }

      await component.deferUpdate();

      const character = characters[characterIndex];
      const characterReport = {
        characters: [character],
        statistics: {
          shiftCount: 0,
          totalSeconds: 0,
          averageSeconds: 0,
          longestSeconds: 0,
        },
        active: Number(character.active) === 1,
        period,
        periodLabel: periods.find((entry) => entry.id === period)?.label ?? period,
        startDate: null,
        endDate: null,
      } satisfies DutyReport;
      const department = departmentStyles[character.job?.toLowerCase() ?? ''] ?? {
        label: 'Public Safety',
        color: 0x5865f2,
        logo: 'https://cdn.discordapp.com/icons/1370049967023980594/f16aacba1b59dcef72fca7cb450ed827.webp?size=1024',
      };

      const loadingMessage = await component.message.reply({
        flags: MessageFlags.IsComponentsV2,
        components: [buildLoadingContainer(period, department.color)],
        allowedMentions: { parse: [] },
      });

      try {
        const report = await getDutyReport([character], period);
        await loadingMessage.edit({
          flags: MessageFlags.IsComponentsV2,
          components: [buildDutyContainer(report, period, false, false)],
          allowedMentions: { parse: [] },
        });
      } catch (error) {
        console.error(`[DutyTime] Failed to load ${period} statistics for character ${character.identifier}:`, error);
        await loadingMessage.edit({
          flags: MessageFlags.IsComponentsV2,
          components: [
            buildStatusContainer('## Unable to load statistics\nPlease try again later.', department.color),
          ],
        });
      }
    });

    collector.on('end', async () => {
      await interaction
        .editReply({
          components: characters.map((character, index) => buildCharacterContainer(character, index, true)),
        })
        .catch(() => undefined);
    });
  } catch (error) {
    console.error('[DutyTime] Failed to load duty statistics:', error);
    await interaction.editReply({
      flags: MessageFlags.IsComponentsV2,
      components: [
        buildStatusContainer('## Unable to load statistics\nPlease try again later.'),
      ],
    });
  }
}
