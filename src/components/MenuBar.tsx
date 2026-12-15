// ============================================================
// 顶部菜单栏 —— 「游戏」「查看」「选项」菜单
// 样式：src/styles/components/_menu-bar.scss（BEM）
// ============================================================

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { SPEED_LEVELS } from '../utils/speed.ts';
import {
  DECLARE_STRATEGIES,
  type DeclareStrategyId,
} from '../core/declare/index.ts';
import PrivilegeMark from './PrivilegeMark.tsx';

interface MenuBarProps {
  /** 点击「新的一局」：只负责发起请求，由 App 弹确认框 */
  onNewGame: () => void;
  /** 点击「重新发牌」：可选择沿用当前种子或指定种子重新发牌 */
  onRedeal: () => void;
  /** 点击「自定义规则」：由 App 弹出只读的规则选项说明 */
  onViewRules: () => void;
  /** 点击「出牌记录」：显示本局出牌（不含发牌记录） */
  onViewPlayLog: () => void;
  /** 点击「导出局面」：导出当前牌局状态 */
  onExportState: () => void;
  /** 点击「导入局面」：从 JSON/JSONC 恢复可继续的局面 */
  onImportState: () => void;
  /** 点击「记牌器」：查看已出牌 / 剩余牌 */
  onViewTracker: () => void;
  /** 点击「初始手牌」：查看本局发牌时的四家手牌 */
  onViewInitialHands: () => void;
  /** 本局是否有可查看的初始手牌记录 */
  hasInitialHands: boolean;
  /** 点击「查看底牌」：查看原始底牌 / 已埋入的底牌 */
  onViewBottomCards: () => void;
  /** 本局是否有可查看的底牌记录 */
  hasBottomCards: boolean;
  /** 对局结束后菜单中的功能不标为特权 */
  showPrivilegeMarks: boolean;
  /** 点击「查看种子」：显示本局的洗牌种子 */
  onViewSeed: () => void;
  /** 当前游戏速度档位（1..5） */
  gameSpeed: number;
  /** 选择速度档位（「选项 → 游戏速度」，不需要弹框） */
  onChangeSpeed: (level: number) => void;
  /** 是否开启「增强鼠标右键」（右键 = 出牌 / 埋底） */
  rightClickConfirm?: boolean;
  /** 选择是否开启「增强鼠标右键」（「选项 → 增强鼠标右键 → 开启 / 关闭」） */
  onChangeRightClick?: (enabled: boolean) => void;
  /** 当前托管 AI 的报主策略 */
  declareStrategy: DeclareStrategyId;
  /** 选择报主策略（「AI → 报主策略」） */
  onChangeDeclareStrategy: (id: DeclareStrategyId) => void;
  /** 是否已有本局（已发过牌）：false = 开始界面，依赖本局的菜单项置灰 */
  hasActiveRound?: boolean;
  /** 手机布局：渲染「☰ + 抽屉菜单」，代替桌面下拉/子菜单 */
  mobile?: boolean;
}

/**
 * 菜单栏下沿的偏移量由 CSS 变量 `--menu-bar-offset` 提供（见 styles/_base.scss），
 * 绝对定位的浮层直接用 `top: var(--menu-bar-offset)`。
 */

function MenuItem({ onClick, checked, disabled, children }: {
  onClick: () => void;
  /** 传入时按「单选」项渲染（前面带勾） */
  checked?: boolean;
  /** 不可用（如开始界面里需要已有牌局的项） */
  disabled?: boolean;
  children: ReactNode;
}) {
  const isRadio = checked !== undefined;
  return (
    <button
      role={isRadio ? 'menuitemradio' : 'menuitem'}
      aria-checked={isRadio ? checked : undefined}
      disabled={disabled}
      className={checked ? 'menu-bar__item menu-bar__item--checked' : 'menu-bar__item'}
      onClick={onClick}
    >
      {isRadio && (
        <span className="menu-bar__check">
          {checked ? '✓' : ''}
        </span>
      )}
      {children}
    </button>
  );
}

/** 手机抽屉里的条目（48px 高） */
function MobileItem({ onClick, checked, disabled, children }: {
  onClick: () => void;
  checked?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const isRadio = checked !== undefined;
  return (
    <button
      type="button"
      role={isRadio ? "menuitemradio" : "menuitem"}
      aria-checked={isRadio ? checked : undefined}
      disabled={disabled}
      className={isRadio && checked
        ? "mobile-menu__item mobile-menu__item--checked"
        : "mobile-menu__item"}
      onClick={onClick}
    >
      {isRadio && (
        <span className="mobile-menu__check">
          {checked ? "✓" : ""}
        </span>
      )}
      {children}
    </button>
  );
}

/** 手机抽屉：一级分类（点击展开 / 收起） */
function MobileGroup({ label, open, onToggle, children }: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className={open
      ? "mobile-menu__group mobile-menu__group--open"
      : "mobile-menu__group"}
    >
      <button
        type="button"
        className="mobile-menu__group-head"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span>{label}</span>
        <span className="mobile-menu__arrow">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="mobile-menu__group-body">
          {children}
        </div>
      )}
    </div>
  );
}

/** 手机抽屉：二级子菜单（如「选项 → 游戏速度 ▸」） */
function MobileSubgroup({ label, value, open, onToggle, children }: {
  label: string;
  value?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div className={open
      ? "mobile-menu__subgroup mobile-menu__subgroup--open"
      : "mobile-menu__subgroup"}
    >
      <button
        type="button"
        className="mobile-menu__subgroup-head"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span>{label}</span>
        {value !== undefined && (
          <span className="mobile-menu__subgroup-value">{value}</span>
        )}
        <span className="mobile-menu__arrow">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div className="mobile-menu__subgroup-body">
          {children}
        </div>
      )}
    </div>
  );
}

type MenuKey = 'game' | 'view' | 'options' | 'ai'

/** 可展开子菜单的条目（触屏点击展开，桌面仍可 hover） */
type SubmenuKey = 'rightclick' | 'speed' | 'declare';

export default function MenuBar({
  onNewGame,
  onRedeal,
  onViewRules,
  onViewPlayLog,
  onExportState,
  onImportState,
  onViewTracker,
  onViewInitialHands,
  hasInitialHands,
  onViewBottomCards,
  hasBottomCards,
  showPrivilegeMarks,
  onViewSeed,
  gameSpeed,
  onChangeSpeed,
  rightClickConfirm = true,
  onChangeRightClick,
  declareStrategy,
  onChangeDeclareStrategy,
  hasActiveRound = true,
  mobile = false,
}: MenuBarProps) {
  const [openMenu, setOpenMenu] = useState<MenuKey | null>(null);
  /** 当前展开的子菜单：触屏没有 hover，必须点击才能展开 */
  const [openSubmenu, setOpenSubmenu] = useState<SubmenuKey | null>(null);
  /** 手机抽屉菜单：展开的一级分类 / 二级子菜单 */
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSection, setDrawerSection] = useState<MenuKey | null>(null);
  const [drawerSubmenu, setDrawerSubmenu] = useState<SubmenuKey | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // 手机抽屉：Esc 关闭
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  // 点击菜单外 / 按 Esc 关闭
  useEffect(() => {
    if (openMenu === null) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  const toggle = (menu: MenuKey) => {
    setOpenSubmenu(null);
    setOpenMenu(prev => (prev === menu ? null : menu));
  };
  const submenuClass = (key: SubmenuKey) => (
    openSubmenu === key
      ? "menu-bar__submenu-group menu-bar__submenu-group--open"
      : "menu-bar__submenu-group"
  );
  const toggleSubmenu = (key: SubmenuKey) => {
    setOpenSubmenu(prev => (prev === key ? null : key));
  };
  const closeThen = (action: () => void) => {
    setOpenMenu(null);
    action();
  };
  const closeDrawerThen = (action: () => void) => {
    setDrawerOpen(false);
    action();
  };
  const toggleDrawerSection = (section: MenuKey) => {
    setDrawerSection(prev => (prev === section ? null : section));
    setDrawerSubmenu(null);
  };
  const toggleDrawerSubmenu = (key: SubmenuKey) => {
    setDrawerSubmenu(prev => (prev === key ? null : key));
  };
  const currentDeclareStrategy = DECLARE_STRATEGIES.find(
    strategy => strategy.id === declareStrategy,
  );

  // ---- 手机：☰ + 侧滑抽屉（与桌面一致的分级菜单：一级分类 → 二级子菜单 → 具体选项） ----
  if (mobile) {
    return (
      <div
        ref={rootRef}
        className={drawerOpen
          ? "menu-bar menu-bar--mobile menu-bar--drawer-open"
          : "menu-bar menu-bar--mobile"}
      >
        <button
          type="button"
          className="mobile-menu__toggle"
          aria-label="菜单"
          aria-haspopup="dialog"
          onClick={() => {
            setDrawerSection(null);
            setDrawerSubmenu(null);
            setDrawerOpen(true);
          }}
        >
          ☰
        </button>
        <span className="menu-bar__title">
          升级 · 拖拉机
        </span>

        {drawerOpen && (
          <div
            className="mobile-menu-overlay"
            onClick={() => setDrawerOpen(false)}
          >
            <div
              className="mobile-menu"
              role="dialog"
              aria-modal="true"
              aria-label="菜单"
              onClick={event => event.stopPropagation()}
            >
              <div className="mobile-menu__header">
                <span className="mobile-menu__title">菜单</span>
                <button
                  type="button"
                  className="mobile-menu__close"
                  aria-label="关闭菜单"
                  onClick={() => setDrawerOpen(false)}
                >
                  ✕
                </button>
              </div>

              <div className="mobile-menu__scroll">
                <MobileGroup
                  label="游戏"
                  open={drawerSection === "game"}
                  onToggle={() => toggleDrawerSection("game")}
                >
                  <MobileItem onClick={() => closeDrawerThen(onNewGame)}>
                    新的一局…
                  </MobileItem>
                  <MobileItem
                    disabled={!hasActiveRound}
                    onClick={() => closeDrawerThen(onRedeal)}
                  >
                    重新发牌…
                  </MobileItem>
                  <MobileItem
                    disabled={!hasActiveRound}
                    onClick={() => closeDrawerThen(onExportState)}
                  >
                    导出局面…
                  </MobileItem>
                  <MobileItem onClick={() => closeDrawerThen(onImportState)}>
                    导入局面…
                  </MobileItem>
                </MobileGroup>

                <MobileGroup
                  label="查看"
                  open={drawerSection === "view"}
                  onToggle={() => toggleDrawerSection("view")}
                >
                  <MobileItem
                    disabled={!hasActiveRound}
                    onClick={() => closeDrawerThen(onViewPlayLog)}
                  >
                    出牌记录…{showPrivilegeMarks && <PrivilegeMark level={1} />}
                  </MobileItem>
                  <MobileItem
                    disabled={!hasActiveRound}
                    onClick={() => closeDrawerThen(onViewTracker)}
                  >
                    记牌器…{showPrivilegeMarks && <PrivilegeMark level={1} />}
                  </MobileItem>
                  <MobileItem
                    disabled={!hasActiveRound || !hasInitialHands}
                    onClick={() => closeDrawerThen(onViewInitialHands)}
                  >
                    初始手牌…{showPrivilegeMarks && <PrivilegeMark level={2} />}
                  </MobileItem>
                  <MobileItem
                    disabled={!hasActiveRound || !hasBottomCards}
                    onClick={() => closeDrawerThen(onViewBottomCards)}
                  >
                    查看底牌…{showPrivilegeMarks && <PrivilegeMark level={2} />}
                  </MobileItem>
                  <MobileItem
                    disabled={!hasActiveRound}
                    onClick={() => closeDrawerThen(onViewSeed)}
                  >
                    查看种子…
                  </MobileItem>
                  <MobileItem onClick={() => closeDrawerThen(onViewRules)}>
                    自定义规则…
                  </MobileItem>
                </MobileGroup>

                <MobileGroup
                  label="选项"
                  open={drawerSection === "options"}
                  onToggle={() => toggleDrawerSection("options")}
                >
                  {onChangeRightClick && (
                    <MobileSubgroup
                      label="增强鼠标右键"
                      value={rightClickConfirm ? "开启" : "关闭"}
                      open={drawerSubmenu === "rightclick"}
                      onToggle={() => toggleDrawerSubmenu("rightclick")}
                    >
                      <div className="mobile-menu__chips">
                        <button
                          type="button"
                          className={rightClickConfirm
                            ? "mobile-menu__chip mobile-menu__chip--active"
                            : "mobile-menu__chip"}
                          onClick={() => closeDrawerThen(() => onChangeRightClick(true))}
                        >
                          开启
                        </button>
                        <button
                          type="button"
                          className={!rightClickConfirm
                            ? "mobile-menu__chip mobile-menu__chip--active"
                            : "mobile-menu__chip"}
                          onClick={() => closeDrawerThen(() => onChangeRightClick(false))}
                        >
                          关闭
                        </button>
                      </div>
                    </MobileSubgroup>
                  )}
                  <MobileSubgroup
                    label="游戏速度"
                    value={String(gameSpeed)}
                    open={drawerSubmenu === "speed"}
                    onToggle={() => toggleDrawerSubmenu("speed")}
                  >
                    <div className="mobile-menu__chips">
                      {SPEED_LEVELS.map(level => (
                        <button
                          key={level}
                          type="button"
                          className={gameSpeed === level
                            ? "mobile-menu__chip mobile-menu__chip--active"
                            : "mobile-menu__chip"}
                          onClick={() => closeDrawerThen(() => onChangeSpeed(level))}
                        >
                          {level}
                        </button>
                      ))}
                    </div>
                  </MobileSubgroup>
                </MobileGroup>

                <MobileGroup
                  label="AI"
                  open={drawerSection === "ai"}
                  onToggle={() => toggleDrawerSection("ai")}
                >
                  <MobileSubgroup
                    label="报主策略"
                    value={currentDeclareStrategy?.name ?? declareStrategy}
                    open={drawerSubmenu === "declare"}
                    onToggle={() => toggleDrawerSubmenu("declare")}
                  >
                    {DECLARE_STRATEGIES.map(strategy => (
                      <MobileItem
                        key={strategy.id}
                        checked={declareStrategy === strategy.id}
                        onClick={() => closeDrawerThen(() => onChangeDeclareStrategy(strategy.id))}
                      >
                        <span title={strategy.description}>
                          {strategy.name}
                        </span>
                      </MobileItem>
                    ))}
                  </MobileSubgroup>
                </MobileGroup>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  const buttonClassName = (menu: MenuKey) =>
    openMenu === menu ? 'menu-bar__button menu-bar__button--open' : 'menu-bar__button';

  return (
    <div
      ref={rootRef}
      className="menu-bar"
    >
      <div className="menu-bar__group">
        <button
          className={buttonClassName('game')}
          onClick={() => toggle('game')}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'game'}
        >
          游戏
        </button>

        {openMenu === 'game' && (
          <div role="menu" className="menu-bar__dropdown">
            <MenuItem onClick={() => closeThen(onNewGame)}>
              新的一局…
            </MenuItem>
            <MenuItem
              disabled={!hasActiveRound}
              onClick={() => closeThen(onRedeal)}
            >
              重新发牌…
            </MenuItem>
            <MenuItem
              disabled={!hasActiveRound}
              onClick={() => closeThen(onExportState)}
            >
              导出局面…
            </MenuItem>
            <MenuItem onClick={() => closeThen(onImportState)}>
              导入局面…
            </MenuItem>
          </div>
        )}
      </div>

      <div className="menu-bar__group">
        <button
          className={buttonClassName('view')}
          onClick={() => toggle('view')}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'view'}
        >
          查看
        </button>

        {openMenu === 'view' && (
          <div role="menu" className="menu-bar__dropdown">
            <MenuItem
              disabled={!hasActiveRound}
              onClick={() => closeThen(onViewPlayLog)}
            >
              出牌记录…{showPrivilegeMarks && <PrivilegeMark level={1} />}
            </MenuItem>
            <MenuItem
              disabled={!hasActiveRound}
              onClick={() => closeThen(onViewTracker)}
            >
              记牌器…{showPrivilegeMarks && <PrivilegeMark level={1} />}
            </MenuItem>
            <MenuItem
              disabled={!hasActiveRound || !hasInitialHands}
              onClick={() => closeThen(onViewInitialHands)}
            >
              初始手牌…{showPrivilegeMarks && <PrivilegeMark level={2} />}
            </MenuItem>
            <MenuItem
              disabled={!hasActiveRound || !hasBottomCards}
              onClick={() => closeThen(onViewBottomCards)}
            >
              查看底牌…{showPrivilegeMarks && <PrivilegeMark level={2} />}
            </MenuItem>
            <MenuItem
              disabled={!hasActiveRound}
              onClick={() => closeThen(onViewSeed)}
            >
              查看种子…
            </MenuItem>
            <MenuItem onClick={() => closeThen(onViewRules)}>
              自定义规则…
            </MenuItem>
          </div>
        )}
      </div>

      <div className="menu-bar__group">
        <button
          className={buttonClassName('options')}
          onClick={() => toggle('options')}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'options'}
        >
          选项
        </button>

        {openMenu === 'options' && (
          <div role="menu" className="menu-bar__dropdown">
            {/* 增强鼠标右键：右键 = 点「出牌 / 埋底」；hover 后右侧展开「开启 / 关闭」子菜单 */}
            {onChangeRightClick && (
              <div className={submenuClass("rightclick")}>
                <button
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={openSubmenu === "rightclick"}
                  title="右键 = 点「出牌 / 埋底」，同时屏蔽浏览器右键菜单"
                  className="menu-bar__item menu-bar__item--parent"
                  onClick={() => toggleSubmenu("rightclick")}
                >
                  增强鼠标右键
                  <span className="menu-bar__arrow">▸</span>
                </button>
                <div role="menu" className="menu-bar__submenu">
                  <MenuItem
                    checked={rightClickConfirm}
                    onClick={() => closeThen(() => onChangeRightClick(true))}
                  >
                    开启
                  </MenuItem>
                  <MenuItem
                    checked={!rightClickConfirm}
                    onClick={() => closeThen(() => onChangeRightClick(false))}
                  >
                    关闭
                  </MenuItem>
                </div>
              </div>
            )}
            {/* 触屏点击 / 桌面鼠标移到「游戏速度」上，展开速度子菜单 */}
            <div className={submenuClass("speed")}>
              <button
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={openSubmenu === "speed"}
                className="menu-bar__item menu-bar__item--parent"
                onClick={() => toggleSubmenu("speed")}
              >
                游戏速度
                <span className="menu-bar__arrow">▸</span>
              </button>
              <div role="menu" className="menu-bar__submenu">
                {SPEED_LEVELS.map(level => (
                  <MenuItem
                    key={level}
                    checked={gameSpeed === level}
                    onClick={() => closeThen(() => onChangeSpeed(level))}
                  >
                    {level}
                  </MenuItem>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* AI 专属菜单：只放托管 AI 的行为开关，避免和游戏 / 查看 / 选项混在一起 */}
      <div className="menu-bar__group">
        <button
          className={buttonClassName('ai')}
          onClick={() => toggle('ai')}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'ai'}
          title="托管 AI 的策略设置"
        >
          AI
        </button>

        {openMenu === 'ai' && (
          <div role="menu" className="menu-bar__dropdown">
            {/* 触屏点击 / 桌面鼠标移到「报主策略」上，展开策略子菜单 */}
            <div className={submenuClass("declare")}>
              <button
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={openSubmenu === "declare"}
                className="menu-bar__item menu-bar__item--parent"
                onClick={() => toggleSubmenu("declare")}
              >
                报主策略
                <span className="menu-bar__arrow">▸</span>
              </button>
              <div role="menu" className="menu-bar__submenu">
                {DECLARE_STRATEGIES.map(strategy => (
                  <MenuItem
                    key={strategy.id}
                    checked={declareStrategy === strategy.id}
                    onClick={() => closeThen(() => onChangeDeclareStrategy(strategy.id))}
                  >
                    <span title={strategy.description}>
                      {strategy.name}
                    </span>
                  </MenuItem>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 右侧标题（纯展示） */}
      <span className="menu-bar__title">
        升级 · 拖拉机
      </span>
    </div>
  );
}
