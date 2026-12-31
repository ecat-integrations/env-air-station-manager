<template>
  <!--
    历史数据（路由 name=history_data）：灰底圆角查询条件卡片（分组行：粒度/时间/参数；
    区间与单位折进可展开次要行；参数 chips 摘要 + 行内展开面板按设备分类分区、多列瀑布流设备块 + 紧凑胶囊勾选）
    + 右侧视图切换（列表/曲线、分图/合并）与查询/导出/重置操作；结果主体（列表/曲线）占满剩余视口
    （页面级不滚动，表格内部滚）。结果区滚动/滚轮下滑时展开区连续渐变收起为单行紧凑摘要条，回到顶部或点击展开恢复。
    列契约：表格/导出列头 = 勾选集全集（checkedKeys 顺序），无数据参数照常占列；网格格缺桶时
    数值参数显 '-'、非数值参数显 '--'；当前粒度不可物化的参数查询时跳过（提交集=可物化子集）但
    列头保留，悬浮「当前粒度不物化」。
    查询流（等间隔网格分页，前端主导）：GET /asm-monitor/history（降序桶行）→
    前端按 uid:attrId 分组透视进「窗口网格」——tick 全集=查询区间内按粒度对齐的桶标（FRONT=floor
    左沿 / BACK=ceil 右沿，结束时刻按 now 封顶、HOUR 过滤未结束桶；见 utils/historyQuery）。
    total=tick 数（pager「共 N 条」=N 个时刻），每页固定 N 个 tick（200/500/1000）按时间段倒序切页：
    第 1 页=窗口末段最新段、翻页向更早、页内时刻亦降序（页序/页内/表格/CSV 同一降序口径）。列表页
    请求以页 tick 区间为查询窗（pageNum=1、order=DESC、pageSize=页 tick 数×参数数且≥2000 护栏）；
    **曲线与导出按完整查询区间取数**（全窗分段/缓存）：曲线轴恒覆盖查询区间，
    不受列表分页影响，曲线模式下隐藏列表分页器；响应行按 dataTime 对位进网格，无数据的 tick 照常成行。
    默认时间窗=今天 00:00 → 次日 00:00，支持 ←/今天/→ 按日快捷平移；时间范围上限（单次跨度 31/400 天）与
    后端 AsmHistoryQueryService 同源（validateHistoryRange），超限前端拦截并显示问号说明。
    参数候选池来自 GET /asm-monitor/stat-params（与 Java SDK listStatParams 同源；
    按 applicableGranularityMask 置灰当前粒度不可物化的参数，勾选态保留但查询时跳过）。
    契约字段（后端并行追加，缺失回退）：stat-params 行 display_unit（缺→storageUnit）/
    device_label（缺→uniqueId）；history 行 display_unit（缺→unit）。响应 total（桶行计数）
    仅为兼容保留，网格分页的 pager 依据=前端窗口 tick 数（见上）。
    非数值 series（ALARM 报警/STATE 状态，白名单 attr）：history 行 value=null + value_text（alarm/normal/
    状态串）+ validCount/totalCount（桶内非空样本数/总样本数，接口字段保留）。列表只显 value_text 原文、
    不显计数（2026-09-09 拍板移除 W1 的 N/M 内联/计数悬浮——计数对运维无读数价值且挤占列宽）、
    alarm 值红（红=报警专属）；曲线按行值域自判分类（stat-params 出参无类别字段）：ALARM（值域仅
    normal/alarm）=红/绿/灰三色状态带子图（bar 逐点着色 + showBackground 灰底，粒度补空缺桶=灰即
    「无数据≠正常」）、STATE（状态串）不画（分类域无自然序，表格读）、数值=折线。合并模式仅数值
    （ALARM 带只在分图）；CSV 值列导 value_text，仅数值参数跟「有效/总数」计数列（非数值不跟）。
  -->
  <div ref="pageRef" class="asm-page asm-history">
    <!--
      查询条件卡片：灰底圆角卡片 + 分组行（粒度 / 时间 / 参数），区间与单位折进
      可展开次要行；参数以 chips 摘要 + 行内展开分组勾选；右侧视图切换（列表/曲线、分图/合并）+ 查询/导出。
    -->
    <div class="asm-filter">
      <!-- 紧凑单行条：结果区滚动/滚轮下滑时由展开区连续渐变折叠而来（宽度变窄自动换行，仍保持一体摘要） -->
      <div class="asm-filter-compact" :style="compactFilterStyle" @click="onCompactBarClick">
        <div class="asm-compact-line">
          <div class="asm-compact-main">
            <label class="asm-compact-field" @click.stop>
              <span>粒度</span>
              <select v-model="filter.granularity" @change="search">
                <option v-for="g in GRANULARITY" :key="g.value" :value="g.value">{{ g.label }}</option>
              </select>
            </label>
            <label class="asm-compact-field" @click.stop>
              <span>开始</span>
              <input type="datetime-local" step="1" v-model="filter.start" />
            </label>
            <label class="asm-compact-field" @click.stop>
              <span>结束</span>
              <input type="datetime-local" step="1" v-model="filter.end" />
            </label>
            <label class="asm-compact-field asm-compact-param" @click.stop>
              <span>参数</span>
              <el-tree-select
                :model-value="checked"
                :data="compactParamTree"
                :props="compactTreeProps"
                multiple
                show-checkbox
                collapse-tags
                collapse-tags-tooltip
                clearable
                :render-after-expand="false"
                default-expand-all
                placeholder="选择参数"
                size="small"
                class="asm-compact-param-select"
                :z-index="3000"
                teleported
                node-key="id"
                @update:model-value="onCompactParamChange"
              />
            </label>
            <div class="asm-filter-actions" @click.stop>
              <div class="asm-seg-group">
                <button type="button" class="asm-seg" :class="{ on: viewMode === 'list' }" @click="viewMode = 'list'">列表</button>
                <button type="button" class="asm-seg" :class="{ on: viewMode === 'chart' }" @click="switchChart">曲线</button>
              </div>
              <div v-if="viewMode === 'chart'" class="asm-seg-group">
                <button type="button" class="asm-seg" :class="{ on: chartLayout === 'split' }" @click="chartLayout = 'split'">分图</button>
                <button type="button" class="asm-seg" :class="{ on: chartLayout === 'merge' }" @click="chartLayout = 'merge'">合并</button>
              </div>
              <div class="asm-filter-query">
                <button type="button" class="asm-primary-btn" :disabled="loading" @click="onQuery">查询</button>
                <button type="button" class="asm-ghost-btn" :disabled="loading || exporting || !submittableKeys.length" @click="exportCsv">{{ exporting ? '导出中…' : '导出' }}</button>
                <button type="button" class="asm-ghost-btn" :disabled="loading" @click="resetQuery">重置</button>
              </div>
            </div>
          </div>
          <button type="button" class="asm-compact-expand" title="展开查询条件" @click.stop="expandFilter">
            <el-icon><ArrowDown /></el-icon>
          </button>
        </div>
      </div>
      <div ref="fullFilterRef" class="asm-filter-full" :style="fullFilterStyle">
        <!-- 粒度行：空白处/右侧箭头展开「区间 + 单位」次要条件 -->
        <div class="asm-filter-row is-expandable" :class="{ open: showMoreFilters }" @click="onFilterRowClick($event, 'more')">
          <span class="asm-filter-name"><span class="asm-filter-label">粒度</span></span>
          <el-radio-group v-model="filter.granularity" @change="search" @click.stop>
            <el-radio-button v-for="g in GRANULARITY" :key="g.value" :value="g.value">{{ g.label }}</el-radio-button>
          </el-radio-group>
          <button
            type="button"
            class="asm-row-caret"
            :class="{ open: showMoreFilters }"
            :aria-expanded="showMoreFilters"
            aria-label="展开区间与单位"
            @click.stop="toggleFilterRow('more')"
          ><el-icon><ArrowDown /></el-icon></button>
        </div>

        <!-- 次要条件：区间 + 单位（默认收起） -->
        <div v-show="showMoreFilters" class="asm-filter-row asm-row-extra">
          <span class="asm-filter-name">
            <span class="asm-filter-label">区间</span>
            <AsmHintIcon text="统计桶区间闭合端" label="区间说明" />
          </span>
          <el-radio-group v-model="filter.mode" @change="search">
            <el-radio-button v-for="m in MODES" :key="m.value" :value="m.value">{{ m.label }}</el-radio-button>
          </el-radio-group>
          <span class="asm-filter-divider">|</span>
          <span class="asm-filter-name">
            <span class="asm-filter-label">展示单位及修约</span>
            <AsmHintIcon text="自定义单位按此页历史查询偏好换算（与监控首页互不影响）；历史查询不修约，小数位仅监控页生效" label="展示单位说明" />
          </span>
          <el-radio-group v-model="filter.unit" @change="search">
            <el-radio-button v-for="u in UNITS" :key="u.value" :value="u.value">{{ u.label }}</el-radio-button>
          </el-radio-group>
          <button type="button" class="asm-ghost-btn asm-unit-edit-btn" @click="openUnitDialog">单位及修约</button>
        </div>

        <!-- 时间行：开始/结束 datetime-local（秒级，壁钟串直传）+ 快捷跳日 + 右侧视图/查询/导出 -->
        <div class="asm-filter-row">
          <span class="asm-filter-name">
            <span class="asm-filter-label">时间</span>
            <AsmHintIcon v-if="rangeLimitHint" :text="rangeLimitHint" label="查询时间说明" />
          </span>
          <label class="asm-filter-item asm-filter-item-inline">
            <span>开始</span>
            <input type="datetime-local" step="1" v-model="filter.start" @keydown.enter.prevent="search" />
          </label>
          <label class="asm-filter-item asm-filter-item-inline">
            <span>结束</span>
            <input type="datetime-local" step="1" v-model="filter.end" @keydown.enter.prevent="search" />
          </label>
          <div class="asm-day-nav" role="group" aria-label="按日切换时间窗">
            <button type="button" class="asm-day-nav-arrow" title="前一天" aria-label="前一天" @click="shiftWindow(-1)"><el-icon><ArrowLeft /></el-icon></button>
            <div class="asm-day-nav-mid" :class="{ split: !isTodayWindow }">
              <button v-if="isTodayWindow" type="button" class="asm-day-nav-today" @click="jumpToToday">今天</button>
              <template v-else>
                <button type="button" class="asm-day-nav-date" :title="dayNavLabel">{{ dayNavLabel }}</button>
                <button type="button" class="asm-day-nav-back" @click="jumpToToday">回今天</button>
              </template>
            </div>
            <button type="button" class="asm-day-nav-arrow" title="后一天" aria-label="后一天" @click="shiftWindow(1)"><el-icon><ArrowRight /></el-icon></button>
          </div>
          <div class="asm-filter-actions">
            <div class="asm-seg-group">
              <button type="button" class="asm-seg" :class="{ on: viewMode === 'list' }" @click="viewMode = 'list'">列表</button>
              <button type="button" class="asm-seg" :class="{ on: viewMode === 'chart' }" @click="switchChart">曲线</button>
            </div>
            <div v-if="viewMode === 'chart'" class="asm-seg-group">
              <button type="button" class="asm-seg" :class="{ on: chartLayout === 'split' }" @click="chartLayout = 'split'">分图</button>
              <button type="button" class="asm-seg" :class="{ on: chartLayout === 'merge' }" @click="chartLayout = 'merge'">合并</button>
            </div>
            <div class="asm-filter-query">
              <button type="button" class="asm-primary-btn" :disabled="loading" @click="onQuery">查询</button>
              <button
                type="button"
                class="asm-ghost-btn"
                :disabled="loading || exporting || !submittableKeys.length"
                title="导出当前查询窗口的全部数据（非本页）"
                @click="exportCsv"
              >{{ exporting ? '导出中…' : '导出' }}</button>
              <button type="button" class="asm-ghost-btn" :disabled="loading" @click="resetQuery">重置</button>
            </div>
          </div>
        </div>

        <!-- 参数行：chips 摘要 + 展开面板按监测首页设备分类分区（分类内多列瀑布流设备块 + 紧凑胶囊勾选） -->
        <div class="asm-filter-row asm-param-row is-expandable" :class="{ open: showParams }" @click="onFilterRowClick($event, 'params')">
          <span class="asm-filter-name">
            <span class="asm-filter-label">参数</span>
            <AsmHintIcon
              text="勾选会被记住，下次进入自动恢复。点击分组标题或空白处，可在全选与全不选之间切换。"
              label="参数说明"
            />
          </span>
          <div v-loading="metaLoading" class="asm-param-groups">
            <div class="asm-param-summary">
              <span
                v-for="chip in checkedParamChips"
                :key="chip.key"
                class="asm-param-chip"
                :title="chip.title"
              >{{ chip.label }}</span>
              <span v-if="!checkedParamChips.length" class="asm-param-empty">未勾选参数</span>
              <button
                v-if="checkedParamChips.length"
                type="button"
                class="asm-param-clear-btn"
                title="清空已选参数"
                @click.stop="clearAllChecked"
              >清空</button>
            </div>
            <div v-show="showParams" class="asm-row-extra asm-param-panel" @click.stop>
              <div class="asm-param-filter-row">
                <el-select v-model="paramDeviceUid" filterable clearable placeholder="按设备筛选（可输入搜索）" size="small" class="asm-param-device">
                  <el-option v-for="d in devices" :key="d.uid" :value="d.uid" :label="d.label" />
                </el-select>
                <el-input v-model="paramKeyword" clearable placeholder="按参数搜索" size="small" class="asm-param-search" />
              </div>
              <div class="asm-param-cats">
                <section v-for="g in pickerGroups" :key="g.key" class="asm-param-cat">
                  <div class="asm-cat-head">
                    <el-checkbox
                      :model-value="g.all"
                      :indeterminate="g.partial"
                      @change="toggleCategory(g, $event)"
                    >{{ g.name }}</el-checkbox>
                    <span class="asm-cat-count">{{ g.selected }}/{{ g.total }}</span>
                    <button type="button" class="asm-cat-all" @click="toggleCategory(g, !g.all)">{{ g.all ? '取消全选' : '全选' }}</button>
                  </div>
                  <div class="asm-param-waterfall">
                    <div
                      v-for="d in g.devices"
                      :key="d.uid"
                      class="asm-param-group"
                      :class="{ 'is-all': groupAllChecked(d), 'is-partial': groupPartialChecked(d) }"
                    >
                      <div class="asm-param-head" @click="toggleGroup(d, !groupAllChecked(d))">
                        <el-checkbox
                          :model-value="groupAllChecked(d)"
                          :indeterminate="groupPartialChecked(d)"
                          @click.stop
                          @change="toggleGroup(d, $event)"
                        >{{ d.label }}</el-checkbox>
                      </div>
                      <div class="asm-param-attrs">
                        <el-tooltip
                          v-for="a in d.attrs"
                          :key="a.attrId"
                          :disabled="isAttrApplicable(a)"
                          content="当前粒度未开启统计（勾选保留，查询时跳过）"
                          placement="top"
                        >
                          <el-checkbox
                            class="asm-param-cb"
                            :model-value="isKeyChecked(d.uid + ':' + a.attrId)"
                            :disabled="!isAttrApplicable(a)"
                            @click.stop
                            @change="toggleParamKey(d.uid + ':' + a.attrId, $event)"
                          >{{ a.paramDisplayName || a.attrId }}{{ attrUnitLabel(a) ? ' (' + attrUnitLabel(a) + ')' : '' }}</el-checkbox>
                        </el-tooltip>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
              <div v-if="!devices.length && !metaLoading" class="asm-empty-inline">暂无可查参数（参数候选来自 stat-params，需先建聚合配置）</div>
              <div v-else-if="!filteredDevices.length && !metaLoading" class="asm-empty-inline">无匹配参数</div>
            </div>
          </div>
          <button
            type="button"
            class="asm-row-caret"
            :class="{ open: showParams }"
            :aria-expanded="showParams"
            aria-label="展开参数"
            @click.stop="toggleFilterRow('params')"
          ><el-icon><ArrowDown /></el-icon></button>
        </div>
      </div>
    </div>

    <p v-if="errorMsg" class="asm-err" @click="errorMsg = ''">{{ errorMsg }}</p>

    <div class="asm-result-body" @scroll.capture="onBodyScrollCapture">
      <!-- 列表：v-if=series 非空（勾选集即列契约）——全窗无数据时表头仍完整、仅 0 数据行 -->
      <div v-show="viewMode === 'list'" v-loading="loading" class="asm-table-wrap">
        <el-table v-if="series.length" :data="tableRows" size="small" height="100%">
          <el-table-column label="时刻" min-width="170" fixed="left">
            <template #default="{ row }">{{ formatLocalDateTime(row.dataTime) }}</template>
          </el-table-column>
          <el-table-column v-for="s in series" :key="s.key" min-width="150">
            <template #header>
              <!-- 不可物化列（当前粒度被提交集剔除、数据恒空）悬浮说明；可物化列不加 tooltip -->
              <el-tooltip :disabled="isSeriesMaterializable(s)" content="当前粒度未开启统计（可在「聚合单位配置」中开启）" placement="top">
                <div class="asm-col-head">
                  <div class="asm-col-name">{{ s.paramName }}</div>
                  <div class="asm-col-unit">{{ s.unit ? '(' + s.unit + ')' : '' }}</div>
                </div>
              </el-tooltip>
            </template>
            <template #default="{ row }">
              <template v-if="row.cells[s.key]">
                <span :class="{ 'asm-alarm-text': isAlarmCell(row.cells[s.key]) }">{{ cellText(row.cells[s.key]) }}</span>
                <!-- 非数值行（ALARM/STATE）不显计数（2026-09-09 拍板移除 W1 的 N/M 内联与计数悬浮）：
                     状态/报警串的读数就是值本身，N/M 对运维无读数价值且挤占列宽；计数呈现只保留数值行
                     既有「·仅局部有效才显」形态（悬浮 validHint，零改动） -->
                <el-tooltip
                  v-if="partialValid(row.cells[s.key])"
                  :content="validHint(row.cells[s.key])"
                  placement="top"
                ><span class="asm-valid-dot">·</span></el-tooltip>
              </template>
              <span v-else class="asm-muted">{{ emptyCellText(s) }}</span>
            </template>
          </el-table-column>
        </el-table>
        <el-empty v-else-if="!loading" description="无数据（选择参数后查询）" />
      </div>

      <div v-show="viewMode === 'chart'" v-loading="loading || chartLoading" class="asm-chart-wrap">
        <!-- 曲线提示条：单位相同/不画曲线数量（仅曲线视图常驻） -->
        <div v-if="viewMode === 'chart' && (sameUnit || (chartLayout === 'split' && stateSeriesCount) || (chartLayout === 'merge' && nonNumericSeriesCount))" class="asm-chart-hints">
          <span v-if="sameUnit" class="asm-merge-hint">单位相同可合并</span>
          <span v-if="chartLayout === 'split' && stateSeriesCount" class="asm-merge-hint">{{ stateSeriesCount }} 项状态参数不画曲线（列表可查）</span>
          <span v-else-if="chartLayout === 'merge' && nonNumericSeriesCount" class="asm-merge-hint">{{ nonNumericSeriesCount }} 项报警/状态参数不画曲线（列表可查）</span>
        </div>
        <!--
          分图：每参数独立 echarts 实例（单 grid 单 series 简单 option）+ CSS grid 排列；
          跨子图 tooltip/axisPointer 联动由官方 echarts.connect 组队提供。（实例一律 markRaw 后入
          data——经 reactive Proxy 驱动 echarts 会破坏 tooltip 挂载，见 bug-record-20260908-233000）
        -->
        <div v-if="chartLayout === 'split'" class="asm-split-grid">
          <!-- 数值 series=折线格、ALARM series=三色带格（矮格），STATE 不出容器（不出空白格、不占 CSS grid 位）；
               参与格共用同一份全查询窗时间轴（按查询区间建轴，不受列表分页影响；connect 联动按 category 值对齐） -->
          <div
            v-for="s in splitSeries"
            :key="s.key"
            :ref="(el) => setSplitRef(s.key, el)"
            class="asm-split-cell"
            :class="{ 'asm-split-cell--band': isBandSeries(s) }"
          ></div>
        </div>
        <!-- 合并：单实例多 series 单 grid（仅数值 series，ALARM 带只在分图）。v-if 全新挂载：持久 v-show 容器在
             display:none 期 init 会落 100x100 默认尺寸且无自适应（图缩左上角），全新元素+nextTick 免疫 -->
        <div v-if="chartLayout === 'merge'" ref="chartEl" class="asm-chart"></div>
        <div v-if="!series.length && !loading" class="asm-chart-empty">
          <el-empty description="无数据（选择参数后查询）" />
        </div>
        <!-- 无数据桶 / 当前布局无可画 series：区别于加载中的明确空态（曲线恒按全查询区间绘制，不分页） -->
        <div v-else-if="chartEmptyText && !loading && !chartLoading" class="asm-chart-empty">
          <el-empty :description="chartEmptyText" />
        </div>
      </div>
    </div>

    <!--
      分页（等间隔网格分页，仅列表视图；自定义分页条）：total=窗口内网格 tick 数（前端计算）
      ——「共 N 条」即 N 个时刻；每页 tick 数 200/500/1000，页序=时间段倒序（第 1 页=窗口末段）。
      曲线视图恒按完整查询区间绘制，不分页，故曲线模式隐藏分页器。
    -->
    <div class="asm-pager" v-if="viewMode === 'list' && gridReady && series.length && gridTotal">
      <span class="asm-pager-info">共 {{ gridTotal }} 条 · 第 {{ currentPage }}/{{ gridTotalPages }} 页</span>
      <button type="button" class="asm-pager-btn" :disabled="currentPage <= 1 || loading" @click="turnPage(1)">首页</button>
      <button type="button" class="asm-pager-btn" :disabled="currentPage <= 1 || loading" @click="turnPage(currentPage - 1)">上一页</button>
      <button type="button" class="asm-pager-btn" :disabled="currentPage >= gridTotalPages || loading" @click="turnPage(currentPage + 1)">下一页</button>
      <button type="button" class="asm-pager-btn" :disabled="currentPage >= gridTotalPages || loading" @click="turnPage(gridTotalPages)">末页</button>
      <label class="asm-pager-size">
        <span>每页</span>
        <select :value="filter.pageSize" @change="changePageSize(Number($event.target.value))">
          <option v-for="n in PAGE_SIZES" :key="n" :value="n">{{ n }}</option>
        </select>
      </label>
    </div>

    <!-- 历史查询单位偏好（HISTORY purpose）：与配置页>单位偏好同源同端点（PUT config-unit），
         一处保存两处生效；编辑口径复用配置页单位 tab 行形态（设备选择 + 参数行单位下拉）。 -->
    <el-dialog v-model="unitDialogVisible" title="历史查询单位" width="680px" append-to-body>
      <div v-loading="unitLoading">
        <el-alert v-if="unitError" type="error" :closable="false" :title="unitError" style="margin-bottom: 10px" />
        <el-select v-model="unitDeviceUid" filterable clearable placeholder="选择设备" size="small" style="width: 300px; margin-bottom: 10px">
          <el-option v-for="d in unitDevices" :key="d.uid" :value="d.uid" :label="d.label" />
        </el-select>
        <table v-if="unitRows.length" class="asm-unit-table">
          <thead>
            <tr><th>参数</th><th>历史查询单位</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in unitRows" :key="r.attrId">
              <td>{{ r.displayName }}</td>
              <td>
                <el-select v-if="r.unitOptions" v-model="r.historyUnit" size="small" style="width: 150px" @change="markUnitDirty(r)">
                  <el-option label="原生（不换算）" value="" />
                  <el-option-group v-for="g in r.unitOptions" :key="g.classLabel" :label="g.classLabel">
                    <el-option v-for="u in g.units" :key="u.key" :value="u.key" :label="u.symbol" />
                  </el-option-group>
                </el-select>
                <span v-else class="asm-muted">{{ r.unitSymbol || '-' }}</span>
              </td>
            </tr>
          </tbody>
        </table>
        <div v-else-if="!unitLoading" class="asm-empty-inline">{{ unitDeviceUid ? '该设备暂无可配单位的数值参数' : '选择设备后编辑其参数的历史查询单位' }}</div>
        <div class="asm-hint">
          单位候选与「配置页 &gt; 单位偏好」同源（一处保存两处生效）。历史查询不修约——小数位仅监控页生效，此处只编辑单位。
          保存后按上方「单位=自定义」口径生效，页面将自动切换并重查。
        </div>
      </div>
      <template #footer>
        <el-button size="small" @click="unitDialogVisible = false">取消</el-button>
        <el-button size="small" type="primary" :loading="unitSaving" :disabled="!unitRows.some((r) => r._dirty)" @click="saveUnitPrefs">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script>
import * as echarts from 'echarts'
import { markRaw } from 'vue'
// keep-alive 契约：Options API 组件 name 必须等于路由 name（history_data），宿主 keep-alive 按组件名匹配缓存。

import { queryHistory, listStatParams, getSnapshot, getConfigUnit, putConfigUnit } from '@/api/asm'
import { formatLocalDateTime, formatLocalInputSeconds } from '@/utils/datetime'
import { downloadCsv, EXPORT_PAGE_TICKS, EXPORT_MAX_ROWS } from '@/utils/historyExport'
import {
  buildGridWindow, gridSegment, pageTicksDesc, allTicksAsc,
  validateHistoryRange, historyRangeLimitHint, todayRangeInputs, shiftRangeByDays, isTodayRange,
} from '@/utils/historyQuery'
import { DEVICE_GROUPS, catalogOf } from '@/utils/deviceCatalog'
import AsmHintIcon from '../components/AsmHintIcon.vue'

const COLLAPSE_RANGE = 160

// 粒度 → applicableGranularityMask 位（与后端 AsmGranularityMask 同定义：bit0=minute/bit1=5min/bit2=hour）
const GRANULARITY_BIT = { MINUTE: 1, FIVE_MIN: 2, HOUR: 4 }

const GRANULARITY = [
  { value: 'MINUTE', label: '分钟' },
  { value: 'FIVE_MIN', label: '5分钟' },
  { value: 'HOUR', label: '小时' },
]
// 区间按钮文案：直接带出闭合端语义 (L,R]/[S,E)
const MODES = [
  { value: 'BACK', label: '后标 (L,R]' },
  { value: 'FRONT', label: '前标 [S,E)' },
]
const UNITS = [
  { value: 'custom', label: '自定义' },
  { value: 'standard', label: '标准' },
]
// 每页 tick 数三档（el-pagination sizes 选择器）：默认 200=既有口径，1000 档让分钟粒度 1 天（1440
// 时刻）两页看完；导出循环按独立档位（EXPORT_PAGE_TICKS）切段，与页面浏览档位解耦
const PAGE_SIZES = [200, 500, 1000]

/**
 * 单页请求 pageSize 护栏下限（桶行数口径）：一页要装下「页 tick 数 × 参数数」的桶行（网格一行 =
 * 一时刻全参数），2000 起步保证小参数集时也不必靠后端分页；REST 侧另有 20000 上限护栏（超限被
 * 钳位时表现为部分格无数据，不崩页），10 参数×1000/页=10000 在护栏内。
 */
const GRID_MIN_QUERY_PAGE_SIZE = 2000

/** REST 侧 pageSize 护栏上限（与后端 AsmHistoryQueryController.MAX_REST_PAGE_SIZE 对齐）。 */
const MAX_REST_PAGE_SIZE = 20000

// 参数勾选记忆（uid:attrId 数组）：跨会话恢复用户粘性选择
const CHECKED_STORAGE_KEY = 'asm-history-checked'

/**
 * 桶行集 → series 分组。列基准=勾选集全集（checkedKeys 顺序）：勾选但窗口无数据的参数照常占列
 * （表头完整、网格格显占位符），不再随返回数据行裁剪列；meta 缺失回退 key 原文（uid/attrId 拆首个 ':'）。
 * unit 优先取行内 display_unit（随查询的 standard/custom 口径变化），行内无单位再回退
 * stat-params 元数据（display_unit→storageUnit）——无数据列只能取 meta 口径。
 */
function buildSeries(checkedKeys, rows, metaByKey) {
  const byKey = new Map()
  const out = []
  for (const key of checkedKeys) {
    const meta = metaByKey.get(key)
    const i = key.indexOf(':')
    const s = {
      key,
      deviceLabel: meta ? meta.deviceLabel : key.slice(0, i),
      paramName: meta ? meta.paramName : key.slice(i + 1),
      unit: '',
      points: [],
    }
    out.push(s)
    byKey.set(key, s)
  }
  for (const r of rows) {
    const s = byKey.get(r.logicDeviceUniqueId + ':' + r.attrId)
    // 行集键不在勾选集（查询在途时勾选被确认/清空改写的竞态）→ 以勾选集为列基准，无列可归则弃
    if (!s) continue
    s.points.push(r)
    if (!s.unit) s.unit = r.display_unit || r.unit || ''
  }
  for (const s of out) {
    if (!s.unit) {
      const meta = metaByKey.get(s.key)
      if (meta) s.unit = meta.unit
    }
    s.name = s.deviceLabel + '·' + s.paramName
  }
  return out
}

/**
 * 网格透视图（降序 ticks × series → 行集）：每个 tick 恒生成一行，cells 按 dataTime(ms) 对位填充
 * （cells 缺键=该 series 此 tick 无桶，占位由调用方按 series 类别定）。表格/曲线/导出共用同一展开；
 * 桶行→tick 按 ms 精确对位的依据=物化桶标即网格边界（对齐写入），越界/错位行在契约外不存在。
 * @param {number[]} ticksDesc 网格 tick ms（降序）
 * @param {Array} seriesArr buildSeries 出参（points=桶行）
 */
function gridPivotRows(ticksDesc, seriesArr) {
  const cellByTick = new Map()
  for (const s of seriesArr) {
    for (const p of s.points) {
      const t = new Date(p.dataTime).getTime()
      let m = cellByTick.get(t)
      if (!m) {
        m = new Map()
        cellByTick.set(t, m)
      }
      m.set(s.key, p)
    }
  }
  return ticksDesc.map((t) => {
    const m = cellByTick.get(t)
    const cells = {}
    if (m) {
      for (const [k, v] of m) cells[k] = v
    }
    return { dataTime: t, cells }
  })
}

// ALARM 三色带配色：红=报警（#f56c6c，与表格 .asm-alarm-text / statusBadge danger 同源，报警专属不挪用）、
// 绿=正常（#67c23a=success）、灰=无数据（#909399=info，showBackground 底色）
const BAND_ALARM_COLOR = '#f56c6c'
const BAND_NORMAL_COLOR = '#67c23a'
const BAND_NONE_COLOR = '#909399'
// 三色图例语义用子图注文字承载：echarts 原生 legend 项=series，单 series 带分不出三色（实测结论）
const BAND_LEGEND_TEXT = '{alarm|■报警} {normal|■正常} {none|■无数据}'
const BAND_LEGEND_RICH = {
  alarm: { color: BAND_ALARM_COLOR, fontSize: 10 },
  normal: { color: BAND_NORMAL_COLOR, fontSize: 10 },
  none: { color: BAND_NONE_COLOR, fontSize: 10 },
}
/**
 * series 类别（行值域自判，stat-params 出参无类别字段——设计决策后端零改动）：
 * NUMERIC=数值折线；ALARM=值域仅 normal/alarm → 三色状态带；STATE=其余状态串 → 不画（表格读）。
 * 判定看该 series 页内行的 value_text 全集：空集=数值（含窗口无行的参数，维持折线空图现状）；
 * 出现二值域之外的串（on/off/cooling 等）即 STATE（该 series 不画，保守不猜测其余行的域）。
 */
function seriesKind(s) {
  let hasText = false
  for (const p of s.points) {
    if (p.value_text == null) continue
    hasText = true
    if (p.value_text !== 'normal' && p.value_text !== 'alarm') return 'STATE'
  }
  return hasText ? 'ALARM' : 'NUMERIC'
}

export default {
  name: 'history_data',
  components: { AsmHintIcon },
  data() {
    const today = todayRangeInputs()
    return {
      GRANULARITY, MODES, UNITS, PAGE_SIZES,
      showMoreFilters: false,
      showParams: false,
      compactTreeProps: { label: 'label', children: 'children', value: 'id', disabled: 'disabled' },
      // 滚动联动折叠进度（0=全部展开，COLLAPSE_RANGE=收起为单行紧凑条）
      collapsePx: 0,
      fullFilterHeight: 280,
      filter: {
        granularity: 'HOUR',
        mode: 'BACK',
        unit: 'custom',
        start: today.start,
        end: today.end,
        pageNum: 1,
        pageSize: 200,
      },
      checked: [],
      devices: [],
      paramKeyword: '',
      paramDeviceUid: '',
      metaLoading: false,
      loading: false,
      chartLoading: false,
      exporting: false,
      rows: [],
      // 全查询窗桶行缓存（曲线/导出共用）：allRowsSig=缓存对应的查询条件签名，
      // 条件变化即失效；allRowsPromise 去重同签名并发请求。曲线恒按全窗绘制，与列表当前页解耦。
      allRows: null,
      allRowsSig: '',
      allRowsPromise: null,
      allRowsPromiseSig: '',
      loadSeq: 0,
      // 网格窗口的 now 锚点（响应式）：每次查询/导出时刷新，使「结束时刻按 now 封顶 + HOUR 未结束桶过滤」
      // 在用户再次点查询时按新 now 重算（computed 缓存不因 Date.now() 变化而失效）
      nowMs: Date.now(),
      // 当前筛选下已成功取数（网格行/分页器的渲染闸）：查询失败/清参时不渲染占位网格行，
      // 免「错误横幅下出现整页 '-' 空行」的误导形态
      gridReady: false,
      // series 类别跨页记忆（key → ALARM/STATE）：类别只能从行值域自判（stat-params 无类别字段），
      // 稀疏 series 在无行页会被判成数值 → 占位符同列跨页翻形；观测到非数值一次即记忆，翻页/换页稳定
      seriesKindMemo: {},
      errorMsg: '',
      viewMode: 'list',
      chartLayout: 'split',
      // echarts 实例必须 markRaw 入 data：Vue3 深度 reactive 会把实例包成 Proxy，经 Proxy 调
      // setOption 破坏 echarts 内部身份比较 → Tooltip 视图永不挂载（bug-record-20260908-233000 根因）。
      mergeChart: null,   // 合并图实例（每渲染重建，markRaw）
      splitCharts: {},    // 分图：series key → 独立实例（每渲染重建，markRaw）
      splitEls: {},       // 分图：series key → 容器元素（函数 ref 收集）
      // 单位及修约弹窗（HISTORY purpose）：snapshot 供设备/参数中文名与单位候选，config-unit 供已存偏好回显
      unitDialogVisible: false,
      unitLoading: false,
      unitSaving: false,
      unitError: '',
      unitSnapDevices: [],
      unitPrefs: [],
      unitDeviceUid: null,
      unitRows: [],
    }
  },
  computed: {
    applicableBit() {
      return GRANULARITY_BIT[this.filter.granularity] || 0
    },
    // 全参数索引 key(uid:attrId) → {deviceLabel, paramName, unit, mask}（回显/series 命名与勾选有效性共用）
    metaByKey() {
      const map = new Map()
      for (const d of this.devices) {
        for (const a of d.attrs) {
          map.set(d.uid + ':' + a.attrId, {
            key: d.uid + ':' + a.attrId,
            deviceLabel: d.label,
            paramName: a.paramDisplayName || a.attrId,
            unit: a.display_unit || a.storageUnit || '',
            mask: a.applicableGranularityMask || 0,
          })
        }
      }
      return map
    },
    // 弹窗搜索过滤：设备名/uid 命中→整组保留；否则只留参数名/attrId 命中的行
    filteredDevices() {
      // 两段筛选：设备下拉（精确选中，clearable 清空=全部）先行，参数关键字在剩余组内再滤参数名
      let pool = this.devices
      if (this.paramDeviceUid) {
        pool = pool.filter((d) => d.uid === this.paramDeviceUid)
      }
      const kw = this.paramKeyword.trim().toLowerCase()
      if (!kw) return pool
      return pool
        .map((d) => {
          if (String(d.label).toLowerCase().includes(kw) || d.uid.toLowerCase().includes(kw)) return d
          const attrs = d.attrs.filter((a) =>
            String(a.paramDisplayName || '').toLowerCase().includes(kw) || String(a.attrId).toLowerCase().includes(kw))
          return attrs.length ? { ...d, attrs } : null
        })
        .filter(Boolean)
    },
    // 参数摘要 chips：勾选集顺序，参数名为显、设备·参数为悬浮全称
    checkedParamChips() {
      return this.checked.map((k) => {
        const m = this.metaByKey.get(k)
        const i = k.indexOf(':')
        const deviceLabel = m ? m.deviceLabel : (i > 0 ? k.slice(0, i) : '')
        const paramName = m ? m.paramName : (i > 0 ? k.slice(i + 1) : k)
        return { key: k, label: paramName, title: deviceLabel + '·' + paramName }
      })
    },
    // 紧凑条参数多级树（分类 → 设备 → 参数；叶子节点 id = uid:attrId，与 checked 同键）
    compactParamTree() {
      const buckets = new Map(DEVICE_GROUPS.map((g) => [g.key, { id: 'cat:' + g.key, label: g.name, children: [] }]))
      for (const d of this.devices) {
        const key = catalogOf(d.uid).group || 'other'
        const target = buckets.get(key) || buckets.get('other')
        target.children.push({
          id: 'dev:' + d.uid,
          label: d.label,
          children: (d.attrs || []).map((a) => {
            const unit = this.attrUnitLabel(a)
            return {
              id: d.uid + ':' + a.attrId,
              label: (a.paramDisplayName || a.attrId) + (unit ? ' (' + unit + ')' : ''),
              disabled: !this.isAttrApplicable(a),
            }
          }),
        })
      }
      return [...buckets.values()].filter((g) => g.children.length)
    },
    compactParamNodeMap() {
      const map = new Map()
      const walk = (nodes) => {
        for (const n of nodes) {
          map.set(n.id, n)
          if (n.children) walk(n.children)
        }
      }
      walk(this.compactParamTree)
      return map
    },
    // 参数选择区按监测首页设备分类分区（温湿度环境/供电/环境调节/安防/采样耗材/标气校准/其他），
    // 分类内设备块走多列瀑布流；空分类不渲染
    pickerGroups() {
      const buckets = new Map(DEVICE_GROUPS.map((g) => [g.key, { key: g.key, name: g.name, devices: [] }]))
      for (const d of this.filteredDevices) {
        const key = catalogOf(d.uid).group || 'other'
        const target = buckets.get(key) || buckets.get('other')
        target.devices.push(d)
      }
      const out = []
      for (const g of buckets.values()) {
        if (!g.devices.length) continue
        let total = 0
        let selected = 0
        for (const d of g.devices) {
          for (const a of d.attrs) {
            if (!this.isAttrApplicable(a)) continue
            total += 1
            if (this.checked.includes(d.uid + ':' + a.attrId)) selected += 1
          }
        }
        out.push({
          ...g,
          total,
          selected,
          all: total > 0 && selected === total,
          partial: selected > 0 && selected < total,
        })
      }
      return out
    },
    // 滚动折叠比例与展开区/紧凑条内联样式（滚动距离连续映射，形成渐变而非瞬切）
    collapseRatio() {
      return Math.min(1, Math.max(0, this.collapsePx / COLLAPSE_RANGE))
    },
    fullFilterStyle() {
      const c = this.collapseRatio
      if (c <= 0.001) return {}
      return {
        maxHeight: `${Math.max(0, (1 - c) * this.fullFilterHeight)}px`,
        opacity: String(Math.max(0, 1 - c)),
        overflow: 'hidden',
        pointerEvents: c > 0.8 ? 'none' : 'auto',
      }
    },
    compactFilterStyle() {
      const c = this.collapseRatio
      const t = c < 0.35 ? 0 : (c - 0.35) / 0.65
      const open = t > 0.85
      return {
        maxHeight: open ? 'none' : `${Math.round(t * 48)}px`,
        opacity: String(t),
        overflow: open ? 'visible' : 'hidden',
        pointerEvents: open ? 'auto' : 'none',
      }
    },
    // 提交集：勾选中当前粒度可物化的（不可物化的保留勾选态置灰、列头保留，仅查询时跳过）
    submittableKeys() {
      const bit = this.applicableBit
      return this.checked.filter((k) => {
        const m = this.metaByKey.get(k)
        return m && (m.mask & bit) !== 0
      })
    },
    series() {
      return buildSeries(this.checked, this.rows, this.metaByKey)
    },
    // 查询条件签名（全窗缓存失效依据）：筛选 + 实际提交参数集 + 生效网格边界（now 封顶/未结束桶过滤）
    querySig() {
      const w = this.gridWindow
      return [
        this.filter.granularity, this.filter.mode, this.filter.unit,
        this.filter.start, this.filter.end, this.submittableKeys.join(','),
        w ? `${w.firstMs}:${w.lastMs}` : 'empty',
      ].join('|')
    },
    // 当前查询窗（模式对齐 + now 封顶 + HOUR 未结束桶过滤，见 utils/historyQuery）；null=窗口内无桶
    gridWindow() {
      return buildGridWindow(
        this.filter.start, this.filter.end, this.filter.granularity, this.filter.pageSize,
        this.filter.mode, this.nowMs)
    },
    // pager total=窗口内网格 tick 数（N 个时刻），非后端桶行数
    gridTotal() {
      return this.gridWindow ? this.gridWindow.total : 0
    },
    gridTotalPages() {
      return Math.max(1, Math.ceil(this.gridTotal / Math.max(1, this.filter.pageSize)))
    },
    currentPage() {
      return Math.min(Math.max(this.filter.pageNum, 1), this.gridTotalPages)
    },
    rangeLimitHint() {
      return historyRangeLimitHint(this.filter.granularity)
    },
    isTodayWindow() {
      return isTodayRange(this.filter.start, this.filter.end)
    },
    dayNavLabel() {
      const s = this.filter.start
      return s ? String(s).slice(0, 10) : '今天'
    },
    // 当前页网格行（降序，表格直用不反转）：tick 恒成行，cells 缺键=该 series 此刻无桶
    tableRows() {
      if (!this.gridReady || !this.gridWindow || !this.series.length) return []
      return gridPivotRows(pageTicksDesc(this.gridWindow, this.filter.pageNum), this.series)
    },
    // 曲线数据源 series：曲线模式用全查询窗缓存行（allRows），列表模式回落当前页 series。
    // 曲线点数/值域判定均基于全窗，不再受列表分页（pageSize/当前页）影响——修复「曲线区间与查询区间不对应」。
    chartSourceSeries() {
      if (this.viewMode === 'chart' && this.allRows != null) {
        return buildSeries(this.checked, this.allRows, this.metaByKey)
      }
      return this.series
    },
    sameUnit() {
      const list = this.viewMode === 'chart' ? this.chartSourceSeries : this.series
      return list.length > 1 && list.every((s) => (s.unit || '') === (list[0].unit || ''))
    },
    // 曲线参与集=数值 series（seriesKind 行值域自判：value_text 空集=数值，stat-params 无类别字段拿到行才能判）
    chartSeries() {
      return this.chartSourceSeries.filter((s) => seriesKind(s) === 'NUMERIC')
    },
    // STATE series（状态串）数 → 分图不画曲线提示文案用
    stateSeriesCount() {
      return this.chartSourceSeries.filter((s) => seriesKind(s) === 'STATE').length
    },
    // 分图参与集：数值折线 + ALARM 三色带（保持勾选顺序混排）；STATE 不参与
    splitSeries() {
      return this.chartSourceSeries.filter((s) => seriesKind(s) !== 'STATE')
    },
    // 当前布局可画 series（渲染清场与空态判定共用口径）：分图=数值+ALARM 带，合并=仅数值
    drawableSeries() {
      return this.chartLayout === 'split' ? this.splitSeries : this.chartSeries
    },
    // 无可画 series 的空态文案：分图全为 STATE / 合并全为非数值，两场景成因不同不共用一句
    emptyChartText() {
      return this.chartLayout === 'split'
        ? '所选参数均为状态类，不绘制曲线（见列表）'
        : '所选参数均为报警/状态类，不参与合并（见分图/列表）'
    },
    // 曲线空态总文案（无桶窗口 / 无可画 series 分因提示；空串=可渲染）
    chartEmptyText() {
      if (!this.gridWindow || !this.gridTotal) return '查询区间内无可展示的数据桶'
      if (!this.drawableSeries.length) return this.emptyChartText
      return ''
    },
    // 非数值 series 数（合并模式提示文案用）
    nonNumericSeriesCount() {
      return this.chartSourceSeries.length - this.chartSeries.length
    },
    // 弹窗设备候选：仅含数值参数（attrGroup==2）的设备——单位只对数值行有意义（配置页同口径）
    unitDevices() {
      return this.unitSnapDevices
        .filter((d) => (d.attrs || []).some((a) => a.attrGroup === 2))
        .map((d) => ({ uid: d.logicDeviceUniqueId, label: d.displayName || d.logicDeviceUniqueId }))
        .sort((a, b) => String(a.label).localeCompare(String(b.label), 'zh-Hans-CN'))
    },
  },
  watch: {
    // 切到曲线：按全查询窗拉齐数据（命中缓存则不重复请求），容器 v-show 生效后再 init/渲染
    viewMode(v) {
      if (v === 'chart') this.openChart()
    },
    chartLayout() {
      this.renderChart()
    },
    unitDeviceUid() {
      this.buildUnitRows()
    },
  },
  mounted() {
    this.loadMeta()
    window.addEventListener('resize', this.resize)
    if (this.$refs.pageRef) this.$refs.pageRef.addEventListener('wheel', this.onPageWheel, { passive: false })
  },
  // keep-alive 复活：容器尺寸可能已变（离开期间窗口缩放/侧栏折叠），补一次 resize
  activated() {
    this.$nextTick(() => this.resize())
  },
  beforeUnmount() {
    window.removeEventListener('resize', this.resize)
    if (this.$refs.pageRef) this.$refs.pageRef.removeEventListener('wheel', this.onPageWheel)
    this.disposeAllCharts()
  },
  methods: {
    formatLocalDateTime,
    // —— 参数选择弹窗 ——
    attrUnitLabel(a) {
      return a.display_unit || a.storageUnit || ''
    },
    isAttrApplicable(a) {
      return ((a.applicableGranularityMask || 0) & this.applicableBit) !== 0
    },
    // 表列头是否当前粒度可物化（meta 缺失=曾被提交过，视为可物化，不加「不物化」悬浮）
    isSeriesMaterializable(s) {
      const m = this.metaByKey.get(s.key)
      return !m || (m.mask & this.applicableBit) !== 0
    },
    isKeyChecked(key) {
      return this.checked.includes(key)
    },
    groupAllChecked(d) {
      const app = d.attrs.filter((a) => this.isAttrApplicable(a))
      return app.length > 0 && app.every((a) => this.checked.includes(d.uid + ':' + a.attrId))
    },
    groupPartialChecked(d) {
      const app = d.attrs.filter((a) => this.isAttrApplicable(a))
      const n = app.filter((a) => this.checked.includes(d.uid + ':' + a.attrId)).length
      return n > 0 && n < app.length
    },
    // 组级全选只作用于可物化参数；取消则清整组（含置灰勾选项——用户取消意图明确）。
    // 直接回填 checked 持久化并重查（列表模式只查当前页，曲线模式按全窗缓存刷新）。
    toggleGroup(d, val) {
      if (val) {
        const appKeys = d.attrs.filter((a) => this.isAttrApplicable(a)).map((a) => d.uid + ':' + a.attrId)
        this.checked = [...new Set([...this.checked, ...appKeys])]
      } else {
        const groupKeys = new Set(d.attrs.map((a) => d.uid + ':' + a.attrId))
        this.checked = this.checked.filter((k) => !groupKeys.has(k))
      }
      this.persistChecked()
      this.seriesKindMemo = {}
      this.search()
    },
    toggleParamKey(key, checked) {
      if (checked) {
        if (!this.checked.includes(key)) this.checked = [...this.checked, key]
      } else {
        this.checked = this.checked.filter((k) => k !== key)
      }
      this.persistChecked()
      this.seriesKindMemo = {}
      this.search()
    },
    // 设备分类级全选/取消（只作用于当前粒度可物化参数）
    toggleCategory(g, val) {
      if (val) {
        const add = []
        for (const d of g.devices) {
          for (const a of d.attrs) {
            if (this.isAttrApplicable(a)) add.push(d.uid + ':' + a.attrId)
          }
        }
        this.checked = [...new Set([...this.checked, ...add])]
      } else {
        const drop = new Set()
        for (const d of g.devices) {
          for (const a of d.attrs) drop.add(d.uid + ':' + a.attrId)
        }
        this.checked = this.checked.filter((k) => !drop.has(k))
      }
      this.persistChecked()
      this.seriesKindMemo = {}
      this.search()
    },
    // 查询卡片可展开行（区间/单位、参数分组）与视图切换
    toggleFilterRow(key) {
      if (key === 'more') this.showMoreFilters = !this.showMoreFilters
      else if (key === 'params') this.showParams = !this.showParams
    },
    onFilterRowClick(e, key) {
      if (e.target.closest('input, select, textarea, button, a, label, .el-radio-group, .el-radio-button, .el-checkbox, .el-select, .el-input, .asm-hint, .asm-row-extra, .asm-param-panel')) return
      this.toggleFilterRow(key)
    },
    switchChart() {
      this.viewMode = 'chart'
    },
    // 查询按钮：先收起展开的条件行再查询
    onQuery() {
      this.showMoreFilters = false
      this.showParams = false
      this.search()
    },
    // —— 单行紧凑查询条：结果区滚动联动折叠 / 恢复 ——
    captureFullFilterHeight() {
      const el = this.$refs.fullFilterRef
      if (el && this.collapsePx <= 0) this.fullFilterHeight = Math.max(el.scrollHeight, 80)
    },
    expandFilter() {
      this.collapsePx = 0
    },
    // 紧凑条树选择变更：只取叶子参数键（勾父级=勾全部子参数），保留当前粒度不可物化的已勾选项
    onCompactParamChange(val) {
      const keys = new Set()
      const collect = (node) => {
        if (node.children && node.children.length) node.children.forEach(collect)
        else keys.add(node.id)
      }
      const selected = Array.isArray(val) ? val : (val == null ? [] : [val])
      for (const id of selected) {
        const node = this.compactParamNodeMap.get(id)
        if (node) collect(node)
      }
      for (const k of this.checked) {
        const m = this.metaByKey.get(k)
        if (m && (m.mask & this.applicableBit) === 0) keys.add(k)
      }
      const next = []
      for (const k of this.checked) {
        if (keys.has(k)) next.push(k)
      }
      for (const k of keys) {
        if (!next.includes(k)) next.push(k)
      }
      this.checked = next
      this.persistChecked()
      this.seriesKindMemo = {}
      this.search()
    },
    onCompactBarClick(e) {
      if (e.target.closest('button, .asm-filter-actions, a, input, select, label, .asm-compact-field')) return
      this.expandFilter()
    },
    // 当前结果区是否存在可滚动溢出容器（表格内部滚动条 / 分图网格）
    resultScroller() {
      const root = this.$refs.pageRef
      if (!root) return null
      if (this.viewMode === 'chart') {
        const grid = root.querySelector('.asm-split-grid')
        return grid && grid.scrollHeight > grid.clientHeight + 4 ? grid : null
      }
      const wraps = root.querySelectorAll('.asm-table-wrap .el-scrollbar__wrap')
      for (const w of wraps) {
        if (w.scrollHeight > w.clientHeight + 4) return w
      }
      return null
    },
    isWheelAtTop(e) {
      let el = e.target
      while (el && el !== document.body && el !== document.documentElement) {
        const style = window.getComputedStyle(el)
        if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1) {
          return el.scrollTop <= 1
        }
        el = el.parentElement
      }
      return true
    },
    onPageWheel(e) {
      if (e.ctrlKey) return
      if (e.target && e.target.closest && e.target.closest(
        'input, select, textarea, .el-select, .el-input, .el-popper, .asm-param-panel, .asm-filter-compact'
      )) return
      let dy = e.deltaY
      if (e.deltaMode === 1) dy *= 16
      else if (e.deltaMode === 2) dy *= COLLAPSE_RANGE
      if (!dy) return
      const scroller = this.resultScroller()
      if (dy > 0) {
        // 向下滚：先连续收起展开条件区（0→COLLAPSE_RANGE），收完后再交给结果区滚动
        if (this.collapsePx < COLLAPSE_RANGE && (this.collapsePx > 0 || scroller)) {
          e.preventDefault()
          if (this.collapsePx <= 0) this.captureFullFilterHeight()
          this.collapsePx = Math.min(COLLAPSE_RANGE, this.collapsePx + dy)
          return
        }
        if (this.collapsePx >= COLLAPSE_RANGE && scroller && !scroller.contains(e.target)) {
          e.preventDefault()
          scroller.scrollTop += dy
        }
        return
      }
      // 向上滚：结果区回到顶部后继续上滚，连续展开条件区
      if (this.collapsePx > 0 && this.isWheelAtTop(e)) {
        e.preventDefault()
        this.collapsePx = Math.max(0, this.collapsePx + dy)
      }
    },
    // 兜底：表格内部滚动条/分图网格被拖动或键盘滚动时直接折叠到单行态
    onBodyScrollCapture(e) {
      const el = e.target
      if (!el || typeof el.scrollTop !== 'number') return
      if (el.scrollTop <= 2 || this.collapsePx >= COLLAPSE_RANGE) return
      if (!el.classList.contains('el-scrollbar__wrap') && !el.classList.contains('asm-split-grid')) return
      if (this.collapsePx <= 0) this.captureFullFilterHeight()
      this.collapsePx = COLLAPSE_RANGE
    },
    // 触发框清除按钮：清空全部勾选并清结果（不发起零参数查询——那只会得到必败错误提示）；
    // 勾选集是列契约与网格行的口径来源，一并归位页码与取数态，免残留上一次查询的网格
    clearAllChecked() {
      this.checked = []
      this.persistChecked()
      this.rows = []
      this.gridReady = false
      this.loadSeq += 1
      this.invalidateFullRows()
      this.disposeAllCharts()
      this.chartLoading = false
      this.seriesKindMemo = {} // 勾选集清空，类别记忆一并归位
      this.filter.pageNum = 1
      this.errorMsg = ''
    },
    persistChecked() {
      try {
        localStorage.setItem(CHECKED_STORAGE_KEY, JSON.stringify(this.checked))
      } catch (e) {
        // 隐私模式写失败 → 仅内存态（刷新丢失，不崩）
      }
    },
    // 勾选记忆恢复：过滤掉当前 meta 已不存在的键（设备/参数下线后不留死勾选）
    restoreChecked() {
      let stored = []
      try {
        const raw = localStorage.getItem(CHECKED_STORAGE_KEY)
        const parsed = raw ? JSON.parse(raw) : null
        if (Array.isArray(parsed)) stored = parsed.filter((k) => typeof k === 'string')
      } catch (e) {
        stored = [] // 脏数据 → 空勾选
      }
      const valid = new Set(this.metaByKey.keys())
      this.checked = stored.filter((k) => valid.has(k))
      if (this.checked.length !== stored.length) this.persistChecked()
    },
    // 重置：恢复默认窗（今天 00:00 → 次日 00:00）/粒度/区间/单位并清参数勾选与结果（零参数不发起查询）
    resetQuery() {
      const today = todayRangeInputs()
      this.filter.granularity = 'HOUR'
      this.filter.mode = 'BACK'
      this.filter.unit = 'custom'
      this.filter.start = today.start
      this.filter.end = today.end
      this.filter.pageNum = 1
      this.checked = []
      this.persistChecked()
      this.rows = []
      this.gridReady = false
      this.loadSeq += 1
      this.invalidateFullRows()
      this.disposeAllCharts()
      this.chartLoading = false
      this.seriesKindMemo = {} // 重置归位默认筛选与勾选集，类别记忆一并归位
      this.errorMsg = ''
    },
    // 按日快捷平移（保持当前窗时长；←/→）
    shiftWindow(delta) {
      const next = shiftRangeByDays(this.filter.start, this.filter.end, delta)
      this.filter.start = next.start
      this.filter.end = next.end
      this.search()
    },
    jumpToToday() {
      const r = todayRangeInputs()
      this.filter.start = r.start
      this.filter.end = r.end
      this.search()
    },
    // —— 查询 ——
    validate() {
      return validateHistoryRange(this.filter.granularity, this.filter.start, this.filter.end)
    },
    queryBase() {
      return {
        granularity: this.filter.granularity,
        start: this.filter.start,
        end: this.filter.end,
        params: this.submittableKeys.join(','),
        mode: this.filter.mode,
        unit: this.filter.unit,
      }
    },
    invalidateFullRows() {
      this.allRows = null
      this.allRowsSig = ''
      this.allRowsPromise = null
      this.allRowsPromiseSig = ''
    },
    async loadMeta() {
      this.metaLoading = true
      try {
        // stat-params（SDK 同源）：只列已建聚合配置的参数（有 stat 桶可查）；
        // device_label/display_unit 为并行追加契约字段，缺失回退 uniqueId/storageUnit
        const res = await listStatParams()
        const metas = (res && res.data) || []
        const map = new Map()
        for (const m of metas) {
          if (!map.has(m.logicDeviceUniqueId)) {
            map.set(m.logicDeviceUniqueId, {
              uid: m.logicDeviceUniqueId,
              label: m.device_label || m.logicDeviceUniqueId,
              attrs: [],
            })
          }
          map.get(m.logicDeviceUniqueId).attrs.push(m)
        }
        this.devices = [...map.values()]
        this.restoreChecked()
      } finally {
        this.metaLoading = false
      }
    },
    /**
     * 全查询窗桶行拉取（曲线/导出共用）：按网格段循环取齐整个查询窗口，
     * 不受列表当前页/每页条数影响；结果按 querySig 缓存复用。返回 { rows, truncated }。
     */
    async loadAllRows() {
      const sig = this.querySig
      if (this.allRows && this.allRowsSig === sig) return { rows: this.allRows, truncated: false }
      if (this.allRowsPromise && this.allRowsPromiseSig === sig) return this.allRowsPromise
      const win = this.gridWindow
      if (!win) return { rows: [], truncated: false }
      const promise = this.fetchAllWindowRows(win)
      this.allRowsPromise = promise
      this.allRowsPromiseSig = sig
      try {
        const result = await promise
        if (this.querySig === sig) {
          this.allRows = result.rows
          this.allRowsSig = sig
        }
        return result
      } finally {
        if (this.allRowsPromise === promise) {
          this.allRowsPromise = null
          this.allRowsPromiseSig = ''
        }
      }
    },
    /** 全窗分段取数：段边界=网格边界，段内 tick 数按 20000 行护栏与参数数动态收窄（长窗口不丢行）。 */
    async fetchAllWindowRows(win) {
      const base = this.queryBase()
      const nParams = Math.max(1, this.submittableKeys.length)
      const chunkTicks = Math.max(1, Math.min(EXPORT_PAGE_TICKS, Math.floor(MAX_REST_PAGE_SIZE / nParams)))
      const guardPageSize = Math.min(MAX_REST_PAGE_SIZE, Math.max(GRID_MIN_QUERY_PAGE_SIZE, chunkTicks * nParams))
      const all = []
      let truncated = false
      for (let fromIdx = 0; fromIdx < win.total; fromIdx += chunkTicks) {
        const toIdx = Math.min(win.total - 1, fromIdx + chunkTicks - 1)
        const loMs = win.firstMs + fromIdx * win.stepMs
        const hiMs = win.firstMs + toIdx * win.stepMs
        const res = await queryHistory({
          ...base,
          start: formatLocalInputSeconds(new Date(loMs)),
          end: formatLocalInputSeconds(new Date(hiMs + win.stepMs)),
          pageNum: 1,
          pageSize: guardPageSize,
          order: 'DESC',
        })
        const rows = ((res || {}).data || {}).rows || []
        for (const r of rows) {
          if (all.length >= EXPORT_MAX_ROWS) { truncated = true; break }
          all.push(r)
        }
        if (truncated) break
      }
      return { rows: all, truncated }
    },
    /** 全窗行 → 当前页 tick 段内的桶行（曲线模式加载全窗后派生表行，切换回列表无需二次请求）。 */
    pageRowsFromAll(all, win, pageNum) {
      const seg = gridSegment(win, pageNum)
      return (all || []).filter((r) => {
        const t = new Date(r.dataTime).getTime()
        return !Number.isNaN(t) && t >= seg.loMs && t <= seg.hiMs
      })
    },
    async load() {
      const err = this.validate()
      if (err) { this.errorMsg = err; return }
      if (!this.submittableKeys.length) { this.errorMsg = '请至少勾选一个当前粒度已开启统计的参数'; return }
      this.nowMs = Date.now()
      const sig = this.querySig
      if (this.allRowsSig && this.allRowsSig !== sig) this.invalidateFullRows()
      const win = this.gridWindow
      const seq = ++this.loadSeq
      this.errorMsg = ''
      if (!win) {
        // 窗口内无桶（不足一步长 / HOUR 当前未结束桶被过滤）：空结果态，不发起请求
        this.rows = []
        this.gridReady = true
        if (this.viewMode === 'chart') {
          this.allRows = []
          this.allRowsSig = sig
          this.disposeAllCharts()
        }
        return
      }
      // 窗口收窄/页大小变更后的陈旧页码先归位（pager 与请求共用同一页区间，避免两处各钳一次）
      if (this.filter.pageNum > win.pages) this.filter.pageNum = win.pages
      this.loading = true
      this.gridReady = false
      if (this.viewMode === 'chart') this.chartLoading = true
      try {
        if (this.viewMode === 'chart') {
          // 曲线模式：拉全查询窗（曲线恒按查询区间绘制，与列表分页解耦），表行由全窗行按当前页派生
          const { rows: all, truncated } = await this.loadAllRows()
          if (seq !== this.loadSeq) return
          if (truncated && this.$message) this.$message.warning(`数据量超过 ${EXPORT_MAX_ROWS} 条上限，仅处理前 ${EXPORT_MAX_ROWS} 条`)
          this.rows = this.pageRowsFromAll(all, win, this.filter.pageNum)
          this.gridReady = true
          this.rememberSeriesKinds()
          await this.$nextTick()
          if (seq === this.loadSeq) this.renderChart()
        } else {
          // 列表模式：仅取当前页段（pageNum 恒 1 由前端网格切分，order=DESC 最新在前）
          const seg = gridSegment(win, this.filter.pageNum)
          const res = await queryHistory({
            ...this.queryBase(),
            start: seg.start,
            end: seg.end,
            pageNum: 1,
            pageSize: Math.min(MAX_REST_PAGE_SIZE,
              Math.max(GRID_MIN_QUERY_PAGE_SIZE, this.filter.pageSize * this.submittableKeys.length)),
            order: 'DESC',
          })
          if (seq !== this.loadSeq) return
          this.rows = ((res || {}).data || {}).rows || []
          this.gridReady = true
          this.rememberSeriesKinds()
        }
      } catch (e) {
        if (seq !== this.loadSeq) return
        this.rows = []
        this.gridReady = false
        this.errorMsg = (e && e.message) || '查询失败'
        if (this.viewMode === 'chart') this.disposeAllCharts()
      } finally {
        if (seq === this.loadSeq) {
          this.loading = false
          this.chartLoading = false
        }
      }
    },
    /**
     * 切到曲线视图（viewMode watcher 调用）：校验 → 拉全窗数据 → 渲染曲线。
     * 校验失败回列表并显示错误横幅，不把状态留在半截曲线页。
     */
    async openChart() {
      const err = this.validate()
      if (err) { this.errorMsg = err; this.viewMode = 'list'; return }
      if (!this.submittableKeys.length) {
        this.errorMsg = '请至少勾选一个当前粒度已开启统计的参数'
        this.viewMode = 'list'
        return
      }
      this.nowMs = Date.now()
      const sig = this.querySig
      if (this.allRowsSig && this.allRowsSig !== sig) this.invalidateFullRows()
      const win = this.gridWindow
      const seq = ++this.loadSeq
      if (!win) {
        this.errorMsg = ''
        this.allRows = []
        this.allRowsSig = sig
        this.rows = []
        this.gridReady = true
        this.disposeAllCharts()
        return
      }
      this.errorMsg = ''
      this.chartLoading = true
      try {
        const { rows: all, truncated } = await this.loadAllRows()
        if (seq !== this.loadSeq) return
        if (truncated && this.$message) this.$message.warning(`数据量超过 ${EXPORT_MAX_ROWS} 条上限，仅处理前 ${EXPORT_MAX_ROWS} 条`)
        this.rows = this.pageRowsFromAll(all, win, this.filter.pageNum)
        this.gridReady = true
        this.rememberSeriesKinds()
        await this.$nextTick()
        if (seq === this.loadSeq) this.renderChart()
      } catch (e) {
        if (seq !== this.loadSeq) return
        this.errorMsg = (e && e.message) || '曲线加载失败'
        this.disposeAllCharts()
      } finally {
        if (seq === this.loadSeq) this.chartLoading = false
      }
    },
    search() {
      this.filter.pageNum = 1
      this.load()
    },
    turnPage(p) {
      this.filter.pageNum = p
      this.load()
    },
    // 每页条数变更：页码归 1 重查（行数口径变了，原页位无意义）。element-plus 经 props 驱动时
    // 只发 size-change（钳位检查读的是未刷新的旧 props，不发 current-change），无双查。
    changePageSize(size) {
      this.filter.pageSize = size
      this.filter.pageNum = 1
      this.load()
    },
    // —— 表格单元格 ——
    // 值槽取值（表格/导出共用口径）：非数值行=value_text 原文、数值行=value、无行/两槽皆空=null
    //（占位由调用方定：表格 '--'、导出空串）。value_text 判定先行——非数值行 value 恒 null。
    cellValue(p) {
      if (!p) return null
      if (p.value_text != null) return p.value_text
      return p.value
    },
    cellText(p) {
      const v = this.cellValue(p)
      return v == null ? '--' : v
    },
    /**
     * series 类别统一出口（占位形态与 CSV 计数列共用同一判定）：本行集有行按值域自判（stat-params
     * 无类别字段）；无行读跨页记忆（rememberSeriesKinds）；两处都没有退数值口径——不做猜测性兜底。
     */
    seriesKindOf(s) {
      return s.points.length ? seriesKind(s) : (this.seriesKindMemo[s.key] || 'NUMERIC')
    },
    /**
     * 空 tick 格占位（等间隔网格行恒在、该 series 此刻无桶）：数值 '-'、非数值（报警/状态）'--'。
     * 两形态区分「数值参数该时刻无样本」与「非数值参数该时刻无观测」——非数值沿既有 '--' 口径
     * （无观测不得被误读为正常态，与曲线灰底「无数据≠正常」同语义），数值 '-' 表纯缺桶。
     */
    emptyCellText(s) {
      return this.seriesKindOf(s) === 'NUMERIC' ? '-' : '--'
    },
    /** 记录本页观测到的非数值 series 类别（数值不记：缺省即数值口径）。 */
    rememberSeriesKinds() {
      for (const s of this.series) {
        if (s.points.length) {
          const kind = seriesKind(s)
          if (kind !== 'NUMERIC') this.seriesKindMemo[s.key] = kind
        }
      }
    },
    // 报警态专属红（#f56c6c，与 statusBadge danger 同源）：仅值串 'alarm' 命中；
    // normal/状态串（on/off/cooling 等）不占红——红保留给报警语义
    isAlarmCell(p) {
      return p.value_text === 'alarm'
    },
    // 非数值行（ALARM/STATE）：value=null + value_text 非空
    isNonNumericCell(p) {
      return p.value_text != null
    },
    hasCounts(p) {
      return p.validCount != null && p.totalCount != null
    },
    // 计数短文本（仅 CSV 数值参数计数列用）：「非空样本数/总样本数」，悬浮全称见 validHint
    countText(p) {
      return `${p.validCount}/${p.totalCount}`
    },
    partialValid(p) {
      return p.validCount != null && p.totalCount != null && p.validCount < p.totalCount
    },
    validHint(p) {
      return `有效 ${p.validCount}/共 ${p.totalCount}`
    },
    // —— 曲线 ——
    resize() {
      if (this.mergeChart) this.mergeChart.resize()
      Object.values(this.splitCharts).forEach((c) => c.resize())
    },
    /** 分图函数 ref 收集（v-for 渲染期逐个回调；卸载时 el=null 清键）。 */
    setSplitRef(key, el) {
      if (el) this.splitEls[key] = el
      else delete this.splitEls[key]
    },
    disposeSplit() {
      Object.values(this.splitCharts).forEach((c) => { try { c.dispose() } catch (e) { /* 已释放 */ } })
      this.splitCharts = {}
    },
    disposeAllCharts() {
      this.disposeSplit()
      if (this.mergeChart) { try { this.mergeChart.dispose() } catch (e) { /* 已释放 */ } this.mergeChart = null }
    },
    renderChart() {
      if (this.viewMode !== 'chart') return
      // 无桶窗口 / 当前布局无可画 series：清场（空态提示由模板 .asm-chart-empty 承载）
      if (!this.gridWindow || !this.gridTotal || !this.drawableSeries.length) { this.disposeAllCharts(); return }
      // 分图/合并同一份全查询窗网格轴：缺数据槽位=null（ALARM 带露灰底承载「无数据≠正常」，数值折线
      // connectNulls 跨接视觉不变）——补空语义不再分布局，统一网格天然覆盖
      const axis = this.buildAxis()
      if (this.chartLayout === 'split') this.renderSplit(axis)
      else this.renderMerge(axis)
    },
    /**
     * 曲线时间轴=全查询窗网格升序（读图方向旧→新，与表格降序展示解耦；connect 联动按 category 值
     * 对齐的硬前提=各子图同一份轴）。轴覆盖完整查询区间（非列表当前页）：
     * tick 全集来自 gridWindow，值来自全窗缓存行 allRows（cells 缺键即缺桶）。
     * 'YYYY-MM-DD HH:mm' 定宽零填充，字典序即时间序。
     */
    buildAxis() {
      const times = []
      const rowByLabel = new Map()
      const win = this.gridWindow
      if (!win) return { times, rowByLabel }
      const rows = gridPivotRows(allTicksAsc(win), this.chartSourceSeries)
      for (const row of rows) {
        const label = formatLocalDateTime(row.dataTime, true)
        times.push(label)
        rowByLabel.set(label, row)
      }
      return { times, rowByLabel }
    },
    // 模板格子形态标记（ALARM 带格=矮格样式）
    isBandSeries(s) {
      return seriesKind(s) === 'ALARM'
    },
    /**
     * 分图：v-for 容器挂载后逐参数全新实例，一次 setOption(notMerge)；
     * echarts.connect 组队提供官方跨子图联动（tooltip/axisPointer/dataZoom/图例同步）——联动按
     * category 值对齐，数值格与带格必须喂同一份补空时间轴（实测：异轴则兄弟格不同步）。
     * v-if 切换布局后容器是全新元素，实例重建天然完成旧图清理。
     * markRaw 后存 data（见 data() 注释）：实例读取恒为 raw，杜绝经 Proxy 调用。
     */
    renderSplit(axis) {
      this.disposeSplit()
      if (this.mergeChart) this.mergeChart.clear()
      this.$nextTick(() => {
        const charts = []
        for (const s of this.splitSeries) {
          const el = this.splitEls[s.key]
          if (!el) continue
          const inst = markRaw(echarts.init(el))
          inst.setOption(this.isBandSeries(s) ? this.splitBandOption(s, axis) : this.splitCellOption(s, axis), true)
          this.splitCharts[s.key] = inst
          charts.push(inst)
        }
        if (charts.length > 1) echarts.connect(charts)
      })
    },
    /** 分图数值格 option：单 grid 单 series 简单形态（教科书用法，宿主实证 Tooltip 正常）。 */
    splitCellOption(s, axis) {
      return {
        animation: false,  // 查询即重建的小图动画无收益，走同步渲染
        title: { text: s.name + (s.unit ? ' (' + s.unit + ')' : ''), left: 6, top: 2, textStyle: { fontSize: 12, fontWeight: 500 } },
        tooltip: { trigger: 'axis', confine: true, axisPointer: { type: 'line' } },
        grid: { left: 48, right: 14, top: 30, bottom: 26 },
        xAxis: { type: 'category', data: axis.times, axisLabel: { hideOverlap: true } },
        yAxis: { type: 'value', scale: true },
        // 单点序列必须显示符号：showSymbol:false 下单点无线段可画=子图空白（1h 窗口小时粒度常态）
        series: [{ name: s.name, type: 'line', showSymbol: s.points.length <= 1, symbolSize: 7, connectNulls: true, data: this.seriesData(s, axis) }],
      }
    },
    /**
     * 分图 ALARM 三色状态带格 option（单 series bar + showBackground，实测验证形态）：
     * 有行桶逐点 itemStyle 着色（alarm=红/normal=绿）、缺桶=null 槽位露灰底；y 轴隐藏（带只承载
     * 状态不承载量值）；tooltip 挂 formatter——bar 底层数值恒 1 无语义，默认渲染只会显「1」。
     */
    splitBandOption(s, axis) {
      // 逐槽取该 series 的行（缺桶=null）；cells 同时供着色与 formatter 取计数，一次遍历两用
      const cells = axis.times.map((label) => {
        const row = axis.rowByLabel.get(label)
        const p = row && row.cells[s.key]
        return p && p.value_text != null ? p : null
      })
      const stateText = (p) => (p.value_text === 'alarm' ? '报警' : '正常')
      return {
        animation: false,
        title: {
          text: s.name + (s.unit ? ' (' + s.unit + ')' : ''),
          left: 6, top: 2, textStyle: { fontSize: 12, fontWeight: 500 },
          // 三色图例语义=子图注小字（原生 legend 项=series，单 series 带分不出三色）
          subtext: BAND_LEGEND_TEXT,
          subtextStyle: { fontSize: 10, rich: BAND_LEGEND_RICH },
        },
        tooltip: {
          trigger: 'axis', confine: true, axisPointer: { type: 'line' },
          // 三态全覆盖：报警/正常带桶计数（有效 N/共 M），无数据不添计数（无行即无计数）
          formatter: (params) => {
            const q = Array.isArray(params) ? params[0] : params
            const p = cells[q.dataIndex]
            if (!p) return `${q.name}｜${s.name}：无数据`
            const counts = this.hasCounts(p) ? `（${this.validHint(p)}）` : ''
            return `${q.name}｜${s.name}：${stateText(p)}${counts}`
          },
        },
        // top 40 让出「标题+三色图例注」两行高度（图例注与带顶重叠过）；left 44 容下首桶居中标签
        //（与数值格绘图区左缘基本对齐），避免首/尾桶标签被画布裁切
        grid: { left: 44, right: 14, top: 40, bottom: 20 },
        xAxis: { type: 'category', data: axis.times, axisLabel: { hideOverlap: true, fontSize: 10 } },
        yAxis: { type: 'value', min: 0, max: 1, show: false },
        series: [{
          name: s.name,
          type: 'bar',
          barWidth: '100%',
          showBackground: true,
          backgroundStyle: { color: BAND_NONE_COLOR },
          data: cells.map((p) => (p ? { value: 1, itemStyle: { color: p.value_text === 'alarm' ? BAND_ALARM_COLOR : BAND_NORMAL_COLOR } } : null)),
        }],
      }
    },
    /**
     * 合并：每渲染 dispose 重建（用后即弃）。v-if 全新元素经 nextTick init（持久 v-show
     * 容器在 display:none 期 init 会落 100x100 默认尺寸且无自适应）。实例 markRaw 后再入 data
     * ——经 reactive Proxy 调 setOption 正是本页 tooltip 失效的根因（bug-record-20260908-233000），
     * markRaw 后在 raw 实例上驱动，tooltip 原生正常，无需任何绕行。
     */
    renderMerge(axis) {
      this.disposeSplit()
      if (this.mergeChart) { this.mergeChart.dispose(); this.mergeChart = null }
      this.$nextTick(() => {
        if (!this.$refs.chartEl || this.viewMode !== 'chart' || this.chartLayout !== 'merge') return
        this.mergeChart = markRaw(echarts.init(this.$refs.chartEl))
        this.mergeChart.setOption(this.mergeChartOption(axis), true)
        // resize 容错：渲染 flush 期调用偶发抛异常，尺寸在 init/setOption 已对齐，此处只是兜底
        try { this.mergeChart.resize() } catch (e) { /* 尺寸已对齐，忽略 */ }
      })
    },
    /** 数值 series data：与轴逐槽对齐（缺桶/无值=null，折线 connectNulls 跨接视觉不变）。 */
    seriesData(s, axis) {
      return axis.times.map((label) => {
        const row = axis.rowByLabel.get(label)
        const p = row && row.cells[s.key]
        return p && p.value != null ? p.value : null
      })
    },
    // 合并：一图多 series，tooltip 逐 series 带 display_unit
    mergeChartOption(axis) {
      // legend 置顶显式 data、axisPointer cross、title 显式关闭。
      // series 名并入单位（legend 与默认 tooltip 渲染均带单位），不挂自定义 formatter——默认渲染
      // 已按时刻逐 series 出值，少一份函数少一分维护面。合并仅数值 series（y 轴 value 语义不被文本破坏）。
      const names = this.chartSeries.map((s) => s.name + (s.unit ? ' (' + s.unit + ')' : ''))
      return {
        title: { show: false },
        animation: false,
        tooltip: { trigger: 'axis', axisPointer: { type: 'cross' } },
        legend: { show: true, type: 'scroll', orient: 'horizontal', top: 4, left: 8, right: 8, height: 28, itemWidth: 18, itemHeight: 10, itemGap: 12, selectedMode: true, data: names },
        grid: { left: 52, right: 16, top: 44, bottom: 32 },
        xAxis: { type: 'category', data: axis.times, axisLabel: { fontSize: 10, hideOverlap: true } },
        yAxis: { type: 'value', scale: true },
        series: this.chartSeries.map((s) => ({
          name: s.name + (s.unit ? ' (' + s.unit + ')' : ''),
          type: 'line',
          showSymbol: s.points.length <= 1,  // 单点序列显示符号（否则空白）
          symbolSize: 7,
          connectNulls: true,
          data: this.seriesData(s, axis),
        })),
      }
    },
    // —— 导出（CSV：本集成 vue-modules 无 xlsx 且禁新增依赖；全窗按网格切段拉取，上限防炸） ——
    async exportCsv() {
      const err = this.validate()
      if (err) { this.errorMsg = err; return }
      if (!this.submittableKeys.length) { this.errorMsg = '请至少勾选一个当前粒度已开启统计的参数'; return }
      this.nowMs = Date.now()
      const win = this.gridWindow
      if (!win) { this.errorMsg = '查询区间内无可展示的数据桶'; return }
      this.exporting = true
      this.errorMsg = ''
      try {
        // 全查询窗桶行（与曲线共用缓存，按 20000 行护栏分段取齐）；未加载则现拉
        const { rows: all, truncated } = await this.loadAllRows()
        if (truncated && this.$message) this.$message.warning(`数据量超过 ${EXPORT_MAX_ROWS} 条上限，仅处理前 ${EXPORT_MAX_ROWS} 条`)
        // 列基准与表格一致=勾选集全集（不可物化/无数据列头保留、值空）；行=全窗网格降序
        //（导出/表格/页序同一「最新在前」口径）。计数列仅数值参数跟「有效/总数」（桶内非空样本数/
        // 总样本数）——非数值参数不跟（2026-09-09 拍板与表格「不显计数」同一裁决），类别判定与
        // 表格占位同源 seriesKindOf（全窗行集自判，比单页判得更准）
        const sList = buildSeries(this.checked, all, this.metaByKey)
        const numericByKey = new Map(sList.map((s) => [s.key, this.seriesKindOf(s) === 'NUMERIC']))
        const ticks = pageTicksDesc({ ...win, pageSize: win.total, pages: 1 }, 1)
        const piv = gridPivotRows(ticks, sList)
        const header = ['时刻', ...sList.flatMap((s) => {
          const nameCol = s.name + (s.unit ? ` (${s.unit})` : '')
          return numericByKey.get(s.key) ? [nameCol, s.name + ' 有效/总数'] : [nameCol]
        })]
        const dataRows = piv.map((r) => [
          formatLocalDateTime(r.dataTime),
          ...sList.flatMap((s) => {
            const p = r.cells[s.key]
            // 值列：非数值行导 value_text 原文（alarm/normal/状态串）、数值行导数值
            const v = this.cellValue(p)
            if (!numericByKey.get(s.key)) return [v == null ? '' : v]
            const c = p && this.hasCounts(p) ? this.countText(p) : ''
            return [v == null ? '' : v, c]
          }),
        ])
        const stamp = formatLocalInputSeconds(new Date()).replace(/\D/g, '')
        downloadCsv(`asm_history_${this.filter.granularity}_${stamp}.csv`, header, dataRows)
      } catch (e) {
        this.errorMsg = (e && e.message) || '导出失败'
      } finally {
        this.exporting = false
      }
    },
    // —— 单位及修约弹窗（HISTORY purpose，与配置页单位 tab 同后端同数据同端点） ——
    async openUnitDialog() {
      this.unitDialogVisible = true
      this.unitError = ''
      this.unitLoading = true
      try {
        // snapshot 与 config-unit 分属 monitor/config 权限域：一侧失败不拖 blank 另一侧（配置页 load 同口径）
        const [snap, prefs] = await Promise.allSettled([getSnapshot('custom'), getConfigUnit()])
        if (snap.status === 'fulfilled') this.unitSnapDevices = (snap.value && snap.value.data) || []
        else this.unitError = '设备清单加载失败（' + ((snap.reason && snap.reason.message) || '无权限或服务异常') + '）'
        if (prefs.status === 'fulfilled') this.unitPrefs = (prefs.value && prefs.value.data) || []
        else if (!this.unitError) this.unitError = '已存偏好加载失败，按原生单位回显（保存仍可用）'
        if (!this.unitDeviceUid && this.unitDevices.length) this.unitDeviceUid = this.unitDevices[0].uid
        this.buildUnitRows()
      } finally {
        this.unitLoading = false
      }
    },
    // 行编辑态重建：数值行（attrGroup==2）；HISTORY 回显=已存偏好（无行='' 即原生）
    buildUnitRows() {
      const dev = this.unitSnapDevices.find((d) => d.logicDeviceUniqueId === this.unitDeviceUid)
      if (!dev) { this.unitRows = []; return }
      const prefs = new Map(this.unitPrefs
        .filter((p) => p.logicDeviceUniqueId === dev.logicDeviceUniqueId && p.purpose === 'HISTORY')
        .map((p) => [p.attrId, p]))
      this.unitRows = (dev.attrs || [])
        .filter((a) => a.attrGroup === 2)
        .sort((a, b) => String(a.displayName || a.attrId).localeCompare(String(b.displayName || b.attrId), 'zh-Hans-CN'))
        .map((a) => {
          const p = prefs.get(a.attrId)
          return {
            attrId: a.attrId,
            displayName: a.displayName || a.attrId,
            unitOptions: a.unitOptions || null,
            unitSymbol: a.unit,
            historyUnit: p ? (p.unit || '') : '',
            _dirty: false,
          }
        })
    },
    markUnitDirty(r) {
      r._dirty = true
    },
    async saveUnitPrefs() {
      const uid = this.unitDeviceUid
      if (!uid) return
      this.unitSaving = true
      try {
        // 只写 HISTORY 单位——小数位历史出口不消费（AsmUnitContract.monitorDisplayPrecision 契约，配置页同语义不写无效字段）
        for (const r of this.unitRows.filter((x) => x._dirty)) {
          await putConfigUnit({ logicDeviceUniqueId: uid, attrId: r.attrId, purpose: 'HISTORY', unit: r.historyUnit || null })
        }
        this.unitDialogVisible = false
        this.$message && this.$message.success('历史查询单位已保存')
        const res = await getConfigUnit()
        this.unitPrefs = (res && res.data) || []
        this.buildUnitRows()
        // HISTORY 偏好仅在 unit=custom 口径生效：保存后切到自定义立即重查看到换算结果
        this.filter.unit = 'custom'
        this.search()
      } catch (e) {
        this.unitError = (e && e.message) || '保存失败'
      } finally {
        this.unitSaving = false
      }
    },
  },
}
</script>

<style scoped>
/* 整页列式布局：查询条件卡片/结果主体/分页固定结构，结果占满剩余视口；
   --shell-h 由 ruoyi 外壳实测（侧栏布局顶栏悬浮时为 0），缺省 84px。 */
.asm-history {
  padding: 12px 16px 8px;
  display: flex;
  flex-direction: column;
  height: calc(100vh - var(--shell-h, 84px));
  min-height: 0;
  box-sizing: border-box;
}

/* 查询条件卡片（灰底圆角 + 分组行 + 虚线分隔） */
.asm-filter {
  padding: 10px 12px;
  background: #f9fafb;
  border: 1px solid #ebeef5;
  border-radius: 8px;
  margin-bottom: 8px;
  flex-shrink: 0;
  overflow: visible;
  position: relative;
  z-index: 6;
}
.asm-filter-full { min-height: 0; }
/* 紧凑单行摘要条（折叠态）：与展开区共用同一组筛选控件与操作按钮 */
.asm-filter-compact { display: block; min-height: 0; position: relative; }
.asm-compact-line { display: flex; align-items: flex-start; gap: 4px; min-height: 44px; width: 100%; min-width: 0; }
.asm-compact-main { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; flex: 1 1 auto; min-width: 0; }
.asm-compact-field {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: #6b7280;
  flex: 0 1 auto;
  max-width: 100%;
  min-width: 0;
  border: none;
  background: transparent;
  padding: 0;
  cursor: default;
}
.asm-compact-field input,
.asm-compact-field select {
  padding: 3px 6px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  font-size: 12px;
  height: 28px;
  background: #fff;
  color: #374151;
  box-sizing: border-box;
}
.asm-compact-field select { min-width: 76px; }
.asm-compact-field input[type="datetime-local"] { min-width: 148px; max-width: 100%; }
.asm-compact-param { cursor: default; }
.asm-compact-param-select { width: 200px; }
.asm-compact-param-select :deep(.el-select__wrapper) { min-height: 28px; font-size: 12px; }
.asm-compact-expand {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: #9ca3af;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
}
.asm-compact-expand:hover { background: #f3f4f6; color: #374151; }
.asm-compact-expand .el-icon { transform: rotate(180deg); }
.asm-filter-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 4px 0; }
.asm-filter-row.is-expandable { cursor: pointer; position: relative; padding-right: 32px; }
.asm-filter-row + .asm-filter-row { border-top: 1px dashed #e5e7eb; margin-top: 4px; padding-top: 8px; }
.asm-filter-name { display: inline-flex; align-items: center; gap: 2px; flex-shrink: 0; min-width: 56px; }
.asm-filter-label { font-size: 12px; color: #6b7280; }
.asm-filter-item { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #6b7280; }
.asm-filter-item-inline { flex-direction: row; align-items: center; gap: 6px; }
.asm-filter-item input,
.asm-filter-item select {
  padding: 4px 8px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  font-size: 13px;
  min-width: 168px;
  height: 30px;
  box-sizing: border-box;
  background: #fff;
  color: #374151;
}
.asm-filter-item input[type="datetime-local"] { min-width: 176px; }
.asm-filter-divider { color: #d1d5db; }
.asm-filter-actions { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-left: auto; }
.asm-filter-query { display: inline-flex; align-items: center; gap: 8px; margin-left: 4px; }
.asm-filter-row :deep(.el-radio-button__inner) {
  padding: 0 10px;
  height: 28px;
  line-height: 28px;
  font-size: 12px;
  box-sizing: border-box;
}
.asm-row-caret {
  position: absolute;
  top: 4px;
  right: 0;
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: #9ca3af;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
}
.asm-row-caret:hover { background: #f3f4f6; color: #374151; }
.asm-row-caret .el-icon { transition: transform 0.2s ease; }
.asm-row-caret.open .el-icon { transform: rotate(180deg); }

/* 主/幽灵按钮 + 分段切换 */
.asm-primary-btn {
  height: 28px;
  padding: 0 12px;
  background: var(--el-color-primary, #409eff);
  color: #fff;
  border: 1px solid var(--el-color-primary, #409eff);
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  line-height: 26px;
}
.asm-primary-btn:disabled { background: #a0cfff; border-color: #a0cfff; cursor: not-allowed; }
.asm-ghost-btn {
  height: 28px;
  padding: 0 12px;
  background: #fff;
  color: #374151;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  line-height: 26px;
}
.asm-ghost-btn:hover:not(:disabled) { background: #f3f4f6; }
.asm-ghost-btn:disabled { color: #c0c4cc; cursor: not-allowed; }
.asm-unit-edit-btn { height: 28px; }
.asm-seg-group {
  display: inline-flex;
  align-items: stretch;
  height: 28px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  overflow: hidden;
  background: #fff;
}
.asm-seg {
  border: none;
  background: #fff;
  color: #374151;
  font-size: 12px;
  padding: 0 12px;
  cursor: pointer;
  line-height: 26px;
  height: 28px;
}
.asm-seg + .asm-seg { border-left: 1px solid #d1d5db; }
.asm-seg.on { background: var(--el-color-primary, #409eff); color: #fff; }

/* 快捷跳日 */
.asm-day-nav { display: inline-flex; align-items: center; height: 30px; gap: 2px; }
.asm-day-nav-arrow {
  width: 22px;
  height: 28px;
  border: none;
  background: transparent;
  color: #6b7280;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
}
.asm-day-nav-arrow:hover { background: #f3f4f6; color: #111827; }
.asm-day-nav-mid {
  display: flex;
  min-width: 72px;
  height: 28px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  overflow: hidden;
  background: #fff;
}
.asm-day-nav-today,
.asm-day-nav-date,
.asm-day-nav-back {
  border: none;
  background: #fff;
  cursor: default;
  font-size: 13px;
  padding: 0 10px;
  color: #374151;
  line-height: 26px;
}
.asm-day-nav-today { flex: 1; font-weight: 600; }
.asm-day-nav-mid.split .asm-day-nav-date {
  flex: 7 1 auto;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  padding: 0 8px;
}
.asm-day-nav-mid.split .asm-day-nav-back {
  flex: 3 0 auto;
  padding: 0 8px;
  font-size: 12px;
  color: var(--el-color-primary, #409eff);
  border-left: 1px dashed #e5e7eb;
  background: #f8fafc;
  cursor: pointer;
}
.asm-day-nav-back:hover { background: #eff6ff; }

/* 参数行：chips 摘要 + 展开分组勾选 */
.asm-param-row { align-items: flex-start; }
.asm-param-groups { display: flex; flex-wrap: wrap; gap: 8px 16px; flex: 1; min-width: 0; }
.asm-param-summary { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-width: 0; flex: 1; padding: 2px 0; }
.asm-param-chip {
  font-size: 12px;
  line-height: 20px;
  padding: 0 8px;
  border-radius: 10px;
  background: #dbeafe;
  color: #1f2937;
  white-space: nowrap;
}
.asm-param-empty { font-size: 13px; color: #9ca3af; }
.asm-param-clear-btn {
  border: none;
  background: none;
  color: var(--el-color-primary, #409eff);
  font-size: 12px;
  cursor: pointer;
  padding: 0 2px;
}
.asm-param-clear-btn:hover { text-decoration: underline; }
.asm-param-groups .asm-row-extra { flex-basis: 100%; width: 100%; }
.asm-param-panel { border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px 10px; background: #fff; }
.asm-param-filter-row { display: flex; gap: 8px; margin-bottom: 8px; }
.asm-param-device { width: 240px; }
.asm-param-search { width: 220px; }
/* 参数分类分区 + 多列瀑布流设备块（列内竖排、块不拆列、紧凑胶囊） */
.asm-param-cats { max-height: 45vh; overflow-y: auto; }
.asm-param-cat { margin-bottom: 10px; }
.asm-param-cat:last-child { margin-bottom: 0; }
.asm-cat-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 8px;
  margin-bottom: 6px;
  background: #f5f7fa;
  border-radius: 4px;
  position: sticky;
  top: 0;
  z-index: 2;
}
.asm-cat-head :deep(.el-checkbox) { height: 22px; margin-right: 0; }
.asm-cat-head :deep(.el-checkbox__label) { font-weight: 600; font-size: 12px; color: #374151; }
.asm-cat-count { font-size: 11px; color: #9ca3af; }
.asm-cat-all {
  margin-left: auto;
  border: none;
  background: none;
  color: var(--el-color-primary, #409eff);
  font-size: 11px;
  cursor: pointer;
  padding: 0 2px;
}
.asm-cat-all:hover { text-decoration: underline; }
.asm-param-waterfall { columns: 230px; column-gap: 10px; }
.asm-param-group {
  break-inside: avoid;
  display: block;
  width: 100%;
  margin: 0 0 6px;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  padding: 4px 8px;
  background: #fff;
  box-sizing: border-box;
}
.asm-param-group.is-all { border-color: #93c5fd; }
.asm-param-group.is-partial { border-color: #fde68a; }
.asm-param-head { font-weight: 600; margin-bottom: 4px; border-radius: 4px; cursor: pointer; }
.asm-param-head :deep(.el-checkbox) { height: 22px; margin-right: 0; }
.asm-param-head :deep(.el-checkbox__label) { font-weight: 600; font-size: 12px; color: #374151; }
.asm-param-attrs { display: flex; flex-wrap: wrap; gap: 4px; align-items: flex-start; }
.asm-param-attrs :deep(.el-checkbox) {
  height: 24px;
  margin-right: 0;
  padding: 0 7px 0 3px;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  background: #fff;
  box-sizing: border-box;
}
.asm-param-attrs :deep(.el-checkbox.is-checked) { background: #eff6ff; border-color: #93c5fd; }
.asm-param-attrs :deep(.el-checkbox.is-disabled) { opacity: 0.45; }
.asm-param-attrs :deep(.el-checkbox__label) { font-size: 12px; font-weight: 400; padding-left: 4px; }
.asm-param-attrs :deep(.el-checkbox__inner) { width: 12px; height: 12px; }
.asm-param-attrs :deep(.el-checkbox__inner::after) { height: 6px; left: 3px; top: 0; }
.asm-empty-inline { color: #909399; padding: 8px; width: 100%; }

/* 错误横幅：红字（点击收起） */
.asm-err { color: #dc2626; font-size: 13px; margin: 0 0 8px; cursor: pointer; flex-shrink: 0; }
.asm-merge-hint { font-size: 12px; color: #9ca3af; }

/* 结果区 */
.asm-result-body { flex: 1; min-height: 0; display: flex; }
.asm-table-wrap {
  flex: 1;
  min-width: 0;
  position: relative;
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 8px;
  overflow: hidden;
}
.asm-table-wrap :deep(.el-table th.el-table__cell) { background: #f9fafb; color: #6b7280; font-weight: 600; font-size: 12px; }
.asm-table-wrap :deep(.el-table .el-table__cell) { padding: 4px 0; }
.asm-chart-wrap { flex: 1; min-width: 0; position: relative; display: flex; flex-direction: column; }
.asm-chart-hints { display: flex; flex-wrap: wrap; gap: 4px 12px; padding: 0 2px 6px; flex-shrink: 0; }
.asm-chart {
  flex: 1 1 auto;
  width: 100%;
  min-height: 280px;
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 8px;
  box-sizing: border-box;
}
/* 分图排列：白底圆角卡片网格（auto-fit 280px，宽屏自动多列） */
.asm-split-grid {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 10px 12px;
  align-content: start;
  overflow-y: auto;
  padding: 2px;
}
.asm-split-cell {
  height: 190px;
  min-width: 0;
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 8px;
  overflow: hidden;
}
/* ALARM 三色带格：矮于数值格（带是状态注记非主曲线）；align-self 免被同排数值格的行轨拉伸回 190px */
.asm-split-cell--band { height: 140px; align-self: start; }
.asm-chart-empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: #fff; border-radius: 8px; }

/* 底部自定义分页 */
.asm-pager {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
  font-size: 12px;
  color: #6b7280;
  flex-shrink: 0;
  min-height: 24px;
}
.asm-pager-info { margin-left: auto; line-height: 24px; }
.asm-pager-btn {
  height: 24px;
  padding: 0 8px;
  font-size: 12px;
  line-height: 22px;
  background: #fff;
  color: #374151;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  cursor: pointer;
}
.asm-pager-btn:hover:not(:disabled) { background: #f3f4f6; }
.asm-pager-btn:disabled { color: #c0c4cc; cursor: not-allowed; }
.asm-pager-size { display: flex; align-items: center; gap: 4px; margin-left: 8px; }
.asm-pager-size select {
  height: 24px;
  padding: 0 6px;
  border: 1px solid #d1d5db;
  border-radius: 4px;
  font-size: 12px;
  line-height: 22px;
  background: #fff;
}

/* 表列头两行：参数中文 + (display_unit) */
.asm-col-head { cursor: default; }
.asm-col-name { font-weight: 600; }
.asm-col-unit { font-size: 12px; color: #909399; font-weight: 400; }
/* 有效性标记：值后 · 悬浮「有效 N/共 M」（validCount<totalCount 才显） */
.asm-valid-dot { color: #e6a23c; font-weight: 700; cursor: help; margin-left: 2px; }
/* 报警态值串专属红（#f56c6c 与 statusBadge danger 同源）：红=报警语义，normal/状态串不占用 */
.asm-alarm-text { color: #f56c6c; font-weight: 600; }
.asm-muted { color: #c0c4cc; }

/* 单位弹窗行表（配置页单位 tab 同形态） */
.asm-unit-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.asm-unit-table th, .asm-unit-table td { border-bottom: 1px solid #ebeef5; padding: 6px 8px; text-align: left; }
.asm-unit-table th { background: #fafafa; color: #606266; }
.asm-hint { margin-top: 8px; font-size: 12px; color: #909399; line-height: 1.6; }
</style>
