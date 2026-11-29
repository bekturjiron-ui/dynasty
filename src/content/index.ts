import { parseContent, type Content } from './schema'
import plan from '../../content/plan.json'
import bosses from '../../content/bosses.json'
import negotiations from '../../content/negotiations.json'
import empire from '../../content/empire.json'
import ranks from '../../content/ranks.json'
import offers from '../../content/offers.json'
import skills from '../../content/skills.json'
import glossary from '../../content/glossary.json'
import changelog from '../../content/changelog.json'
import sandbox from '../../content/sandbox.json'
import exam from '../../content/exam.json'

const lessonFiles = import.meta.glob('../../content/lessons/*.json', { eager: true, import: 'default' })

let content: Content
let contentError: string | null = null
try {
  content = parseContent({ lessonFiles, bosses, negotiations, empire, plan, ranks, offers, skills, glossary, changelog, sandbox, exam })
} catch (e) {
  contentError = e instanceof Error ? e.message : String(e)
  content = { lessons: {}, bosses: {}, negotiations: {}, empire: { rival: { name: '', motto: '', news: [] }, buildings: [] }, missions: [], weeks: [], ranks: [], offers: [], skills: [], glossary: [], changelog: [], sandbox: [], exam: { passPct: 80, perSkill: 1, reward: { capital: 0, xp: 0 }, questions: [] } }
}

export { content, contentError }
