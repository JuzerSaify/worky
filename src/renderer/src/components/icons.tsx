import { createElement, forwardRef, type SVGProps } from 'react'
import {
  Add01Icon,
  CursorMagicSelection02Icon,
  Mic01Icon,
  MicOff01Icon,
  Alert02Icon,
  AlertCircleIcon,
  ArrowDown01Icon,
  ArrowDown02Icon,
  ArrowDownDoubleIcon,
  ArrowExpand01Icon,
  ArrowLeft01Icon,
  ArrowLeft02Icon,
  ArrowRight01Icon,
  ArrowRight02Icon,
  ArrowShrink01Icon,
  ArrowUp02Icon,
  ArrowUpDownIcon,
  Atom02Icon,
  Attachment01Icon,
  BookOpen01Icon,
  Bug01Icon,
  BookOpen02Icon,
  BookBookmark01Icon,
  BotIcon,
  BrainIcon,
  BrowserIcon,
  Camera01Icon,
  Cancel01Icon,
  CancelCircleIcon,
  CheckListIcon,
  CheckmarkCircle02Icon,
  CircleIcon,
  Clock01Icon,
  Clock04Icon,
  CompassIcon,
  ComputerIcon,
  ComputerTerminal01Icon,
  Copy01Icon,
  CpuIcon,
  Cursor01Icon,
  CursorPointer01Icon,
  DashboardSpeed01Icon,
  Delete02Icon,
  Download04Icon,
  File01Icon,
  File02Icon,
  FileAddIcon,
  FileEditIcon,
  FileScriptIcon,
  Folder01Icon,
  FolderOpenIcon,
  ViewIcon,
  ViewOffIcon,
  FolderAddIcon,
  FolderSearchIcon,
  FolderTreeIcon,
  GeometricShapes01Icon,
  GitCompareIcon,
  GitBranchIcon,
  Globe02Icon,
  GridTableIcon,
  Home01Icon,
  HourglassIcon,
  LaptopIcon,
  Image01Icon,
  InformationCircleIcon,
  KeyboardIcon,
  Layers01Icon,
  LinkSquare02Icon,
  Message01Icon,
  Moon02Icon,
  MoreHorizontalIcon,
  Notification01Icon,
  PaintBoardIcon,
  PencilEdit01Icon,
  PencilEdit02Icon,
  PlugSocketIcon,
  RefreshIcon,
  Search01Icon,
  Search02Icon,
  SearchFocusIcon,
  SecurityCheckIcon,
  SecurityIcon,
  Settings01Icon,
  Settings02Icon,
  Shield01Icon,
  ShieldEnergyIcon,
  SidebarLeft01Icon,
  SidebarLeftIcon,
  SidebarRight01Icon,
  SidebarRightIcon,
  SlidersHorizontalIcon,
  SourceCodeIcon,
  SquareLock02Icon,
  StarIcon,
  StopIcon,
  Sun03Icon,
  TestTube01Icon,
  TextIcon,
  Tick02Icon,
  UnavailableIcon,
  Undo02Icon,
  UnfoldMoreIcon,
  UserIcon,
  WorkflowSquare01Icon,
  Wrench01Icon,
  GhostIcon,
  Idea01Icon,
  PinIcon,
  PinOffIcon,
  FlashIcon,
  Rocket01Icon,
  SparklesIcon,
  Calendar03Icon,
  PlayIcon,
  PauseIcon,
  LibraryIcon,
  Robot01Icon
} from '@hugeicons/core-free-icons'
import { cn } from '@/lib/utils'

/*
 * Worky's icons: Hugeicons "stroke rounded" (MIT), drawn at a 1.5 stroke.
 * Exported under the names the app already uses, so a screen imports icons from here and never
 * from an icon package directly. To add one: find it in Hugeicons and add a line below.
 */

type IconNode = readonly (readonly [string, { readonly [key: string]: string | number }])[]
export type IconProps = Omit<SVGProps<SVGSVGElement>, 'ref'> & { size?: number | string; strokeWidth?: number | string }

/** Child attributes that the <svg> sets for every shape, so a prop or class can change them. */
const INHERITED = new Set(['key', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin'])

function icon(node: IconNode, name: string) {
  const children = node.map(([tag, attrs], i) => {
    const own: Record<string, string | number> = { key: i }
    for (const [k, v] of Object.entries(attrs)) if (!INHERITED.has(k)) own[k] = v
    // Shapes drawn without a stroke (dots, fills) must not pick up the outline.
    if (!('stroke' in attrs)) own.stroke = 'none'
    return [tag, own] as const
  })
  const Icon = forwardRef<SVGSVGElement, IconProps>(function Icon({ size = 24, strokeWidth = 1.5, className, ...rest }, ref) {
    return createElement(
      'svg',
      {
        ref,
        xmlns: 'http://www.w3.org/2000/svg',
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': rest['aria-label'] ? undefined : true,
        className: cn('icon', className),
        ...rest
      },
      children.map(([tag, own]) => createElement(tag, own))
    )
  })
  Icon.displayName = name
  return Icon
}

export const AppWindow = icon(BrowserIcon as IconNode, 'AppWindow')
export const ArrowDown = icon(ArrowDown02Icon as IconNode, 'ArrowDown')
export const ArrowDownToLine = icon(Download04Icon as IconNode, 'ArrowDownToLine')
export const ArrowDownUp = icon(ArrowUpDownIcon as IconNode, 'ArrowDownUp')
export const ArrowLeft = icon(ArrowLeft02Icon as IconNode, 'ArrowLeft')
export const ArrowRight = icon(ArrowRight02Icon as IconNode, 'ArrowRight')
export const ArrowUp = icon(ArrowUp02Icon as IconNode, 'ArrowUp')
export const Atom = icon(Atom02Icon as IconNode, 'Atom')
export const Ban = icon(UnavailableIcon as IconNode, 'Ban')
export const Bell = icon(Notification01Icon as IconNode, 'Bell')
export const BookOpen = icon(BookOpen01Icon as IconNode, 'BookOpen')
export const BookMarked = icon(BookBookmark01Icon as IconNode, 'BookMarked')
export const BookOpenText = icon(BookOpen02Icon as IconNode, 'BookOpenText')
export const Bug = icon(Bug01Icon as IconNode, 'Bug')
export const Bot = icon(BotIcon as IconNode, 'Bot')
export const Brain = icon(BrainIcon as IconNode, 'Brain')
export const Camera = icon(Camera01Icon as IconNode, 'Camera')
export const Check = icon(Tick02Icon as IconNode, 'Check')
export const ChevronDown = icon(ArrowDown01Icon as IconNode, 'ChevronDown')
export const ChevronLeft = icon(ArrowLeft01Icon as IconNode, 'ChevronLeft')
export const ChevronRight = icon(ArrowRight01Icon as IconNode, 'ChevronRight')
export const ChevronsDown = icon(ArrowDownDoubleIcon as IconNode, 'ChevronsDown')
export const ChevronsUpDown = icon(UnfoldMoreIcon as IconNode, 'ChevronsUpDown')
export const Circle = icon(CircleIcon as IconNode, 'Circle')
export const CircleAlert = icon(AlertCircleIcon as IconNode, 'CircleAlert')
export const CircleCheck = icon(CheckmarkCircle02Icon as IconNode, 'CircleCheck')
export const CircleX = icon(CancelCircleIcon as IconNode, 'CircleX')
export const Clock = icon(Clock01Icon as IconNode, 'Clock')
export const CodeXml = icon(SourceCodeIcon as IconNode, 'CodeXml')
export const Compass = icon(CompassIcon as IconNode, 'Compass')
export const Copy = icon(Copy01Icon as IconNode, 'Copy')
export const Cpu = icon(CpuIcon as IconNode, 'Cpu')
export const Download = icon(Download04Icon as IconNode, 'Download')
export const Ellipsis = icon(MoreHorizontalIcon as IconNode, 'Ellipsis')
export const ExternalLink = icon(LinkSquare02Icon as IconNode, 'ExternalLink')
export const File = icon(File01Icon as IconNode, 'File')
export const FileBraces = icon(FileScriptIcon as IconNode, 'FileBraces')
export const FileCode = icon(FileScriptIcon as IconNode, 'FileCode')
export const FileDiff = icon(FileEditIcon as IconNode, 'FileDiff')
export const FileImage = icon(Image01Icon as IconNode, 'FileImage')
export const FilePen = icon(FileEditIcon as IconNode, 'FilePen')
export const FilePenLine = icon(FileEditIcon as IconNode, 'FilePenLine')
export const FilePlus = icon(FileAddIcon as IconNode, 'FilePlus')
export const FileText = icon(File02Icon as IconNode, 'FileText')
export const FlaskConical = icon(TestTube01Icon as IconNode, 'FlaskConical')
export const Folder = icon(Folder01Icon as IconNode, 'Folder')
export const FolderOpen = icon(FolderOpenIcon as IconNode, 'FolderOpen')
export const FolderSearch = icon(FolderSearchIcon as IconNode, 'FolderSearch')
export const FolderTree = icon(FolderTreeIcon as IconNode, 'FolderTree')
export const Gauge = icon(DashboardSpeed01Icon as IconNode, 'Gauge')
export const GitBranch = icon(GitBranchIcon as IconNode, 'GitBranch')
export const GitCompare = icon(GitCompareIcon as IconNode, 'GitCompare')
export const Globe = icon(Globe02Icon as IconNode, 'Globe')
export const Hammer = icon(Wrench01Icon as IconNode, 'Hammer')
export const History = icon(Clock04Icon as IconNode, 'History')
export const Hourglass = icon(HourglassIcon as IconNode, 'Hourglass')
export const House = icon(Home01Icon as IconNode, 'House')
export const Info = icon(InformationCircleIcon as IconNode, 'Info')
export const Laptop = icon(LaptopIcon as IconNode, 'Laptop')
export const Keyboard = icon(KeyboardIcon as IconNode, 'Keyboard')
export const Layers = icon(Layers01Icon as IconNode, 'Layers')
export const ListTodo = icon(CheckListIcon as IconNode, 'ListTodo')
/** A plain ring spinner: a faint track and one arc (spin it with animate-spin). */
export const LoaderCircle = forwardRef<SVGSVGElement, IconProps>(function LoaderCircle({ size = 24, strokeWidth = 2.25, className, ...rest }, ref) {
  return createElement(
    'svg',
    { ref, xmlns: 'http://www.w3.org/2000/svg', width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth, strokeLinecap: 'round', 'aria-hidden': true, className: cn('icon', className), ...rest },
    createElement('circle', { cx: 12, cy: 12, r: 9, opacity: 0.18 }),
    createElement('path', { d: 'M21 12a9 9 0 0 0-9-9' })
  )
})
export const Lock = icon(SquareLock02Icon as IconNode, 'Lock')
export const Maximize2 = icon(ArrowExpand01Icon as IconNode, 'Maximize2')
export const MessageSquare = icon(Message01Icon as IconNode, 'MessageSquare')
export const Minimize2 = icon(ArrowShrink01Icon as IconNode, 'Minimize2')
export const Monitor = icon(ComputerIcon as IconNode, 'Monitor')
export const Moon = icon(Moon02Icon as IconNode, 'Moon')
export const MousePointer2 = icon(Cursor01Icon as IconNode, 'MousePointer2')
export const MousePointerClick = icon(CursorPointer01Icon as IconNode, 'MousePointerClick')
export const Palette = icon(PaintBoardIcon as IconNode, 'Palette')
export const PanelLeft = icon(SidebarLeftIcon as IconNode, 'PanelLeft')
export const PanelLeftClose = icon(SidebarLeft01Icon as IconNode, 'PanelLeftClose')
export const PanelLeftOpen = icon(SidebarLeftIcon as IconNode, 'PanelLeftOpen')
export const PanelRight = icon(SidebarRightIcon as IconNode, 'PanelRight')
export const PanelRightClose = icon(SidebarRight01Icon as IconNode, 'PanelRightClose')
export const Pencil = icon(PencilEdit01Icon as IconNode, 'Pencil')
export const Plug = icon(PlugSocketIcon as IconNode, 'Plug')
export const FolderPlus = icon(FolderAddIcon as IconNode, 'FolderPlus')
export const Star = icon(StarIcon as IconNode, 'Star')
export const Paperclip = icon(Attachment01Icon as IconNode, 'Paperclip')
export const Plus = icon(Add01Icon as IconNode, 'Plus')
export const RefreshCw = icon(RefreshIcon as IconNode, 'RefreshCw')
export const RotateCw = icon(RefreshIcon as IconNode, 'RotateCw')
export const ScanSearch = icon(SearchFocusIcon as IconNode, 'ScanSearch')
export const Search = icon(Search01Icon as IconNode, 'Search')
export const Settings = icon(Settings02Icon as IconNode, 'Settings')
export const Settings2 = icon(Settings01Icon as IconNode, 'Settings2')
export const Shapes = icon(GeometricShapes01Icon as IconNode, 'Shapes')
export const Sheet = icon(GridTableIcon as IconNode, 'Sheet')
export const Shield = icon(Shield01Icon as IconNode, 'Shield')
export const ShieldAlert = icon(ShieldEnergyIcon as IconNode, 'ShieldAlert')
export const ShieldCheck = icon(SecurityCheckIcon as IconNode, 'ShieldCheck')
export const ShieldQuestion = icon(SecurityIcon as IconNode, 'ShieldQuestion')
export const SlidersHorizontal = icon(SlidersHorizontalIcon as IconNode, 'SlidersHorizontal')
export const Square = icon(StopIcon as IconNode, 'Square')
export const SquarePen = icon(PencilEdit02Icon as IconNode, 'SquarePen')
export const SquareTerminal = icon(ComputerTerminal01Icon as IconNode, 'SquareTerminal')
export const Sun = icon(Sun03Icon as IconNode, 'Sun')
export const TextCursorInput = icon(TextIcon as IconNode, 'TextCursorInput')
export const TextSearch = icon(Search02Icon as IconNode, 'TextSearch')
export const Trash2 = icon(Delete02Icon as IconNode, 'Trash2')
export const TriangleAlert = icon(Alert02Icon as IconNode, 'TriangleAlert')
export const Undo2 = icon(Undo02Icon as IconNode, 'Undo2')
export const User = icon(UserIcon as IconNode, 'User')
export const Eye = icon(ViewIcon as IconNode, 'Eye')
export const EyeOff = icon(ViewOffIcon as IconNode, 'EyeOff')
export const Workflow = icon(WorkflowSquare01Icon as IconNode, 'Workflow')
export const Wrench = icon(Wrench01Icon as IconNode, 'Wrench')
export const X = icon(Cancel01Icon as IconNode, 'X')

// Names the shadcn/ui primitives use.
export { Check as CheckIcon, ChevronRight as ChevronRightIcon, Circle as CircleIcon, X as XIcon, Search as SearchIcon }
export const Ghost = icon(GhostIcon as IconNode, 'Ghost')
export const Zap = icon(FlashIcon as IconNode, 'Zap')
export const Rocket = icon(Rocket01Icon as IconNode, 'Rocket')
export const Sparkles = icon(SparklesIcon as IconNode, 'Sparkles')
export const Calendar = icon(Calendar03Icon as IconNode, 'Calendar')
export const Play = icon(PlayIcon as IconNode, 'Play')
export const Pause = icon(PauseIcon as IconNode, 'Pause')
export const Mic = icon(Mic01Icon as IconNode, 'Mic')
/** Live: Worky working on your screen while you watch. */
export const Live = icon(CursorMagicSelection02Icon as IconNode, 'Live')
export const MicOff = icon(MicOff01Icon as IconNode, 'MicOff')
export const Library = icon(LibraryIcon as IconNode, 'Library')
export const Robot = icon(Robot01Icon as IconNode, 'Robot')
export const Lightbulb = icon(Idea01Icon as IconNode, 'Lightbulb')
export const Pin = icon(PinIcon as IconNode, 'Pin')
export const PinOff = icon(PinOffIcon as IconNode, 'PinOff')
