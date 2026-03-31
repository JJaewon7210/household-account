const SHEET_ID = '1m1AHfNDZluGomtzo9fGd9z3P1RJ2NSzvvS4xZVWAyfc';
const ALL_MONTHS = ['25.12', '26.01', '26.02']; 

// Fixed Expenses keywords
const FIXED_KEYWORDS = ['통신', '인터넷', '구독', '넷플릭스', '유튜브', '보험', '관리비', '월세', '청약', 'T 우주', '대출', '정수기'];

let monthSelect, loadingOverlay, loadingMsg;
let els = {};

let trendChartObj = null;

// Global state for Report & Modal
let currentDailyMap = {};
let currentSheetYearMonth = '';
let currentReportData = {};

function initGlobals() {
    monthSelect = document.getElementById('monthSelect');
    loadingOverlay = document.getElementById('loadingOverlay');
    loadingMsg = document.getElementById('loadingMsg');

    els = {
        totalIncome: document.getElementById('totalIncome'),
        totalExpense: document.getElementById('totalExpense'),
        predictedExpense: document.getElementById('predictedExpense'),
        maxExpenseAmount: document.getElementById('maxExpenseAmount'),
        maxExpenseDesc: document.getElementById('maxExpenseDesc'),
        userBreakdown: document.getElementById('userBreakdown'),
        transactionBody: document.getElementById('transactionBody'),
        txCount: document.getElementById('txCount'),
        trendStatus: document.getElementById('trendStatus'),
        
        calendarGrid: document.getElementById('calendarGrid'),
        fixedExpenseList: document.getElementById('fixedExpenseList'),
        fixedExpenseTotal: document.getElementById('fixedExpenseTotal'),
        categoryBreakdown: document.getElementById('categoryBreakdown'),
        
        // New Features
        timelineContainer: document.getElementById('timelineContainer'),
        wordCloud: document.getElementById('wordCloud'),
        weekendAnalysis: document.getElementById('weekendAnalysis'),

        // Daily Modal
        dailyDetailModal: document.getElementById('dailyDetailModal'),
        modalDateTitle: document.getElementById('modalDateTitle'),
        modalTotalAmt: document.getElementById('modalTotalAmt'),
        modalItemList: document.getElementById('modalItemList'),
        modalCloseBtn: document.getElementById('modalCloseBtn'),

        // Report Modal
        reportBtn: document.getElementById('reportBtn'),
        reportModal: document.getElementById('reportModal'),
        reportContent: document.getElementById('reportContent'),
        reportCloseBtn: document.getElementById('reportCloseBtn'),
        reportOkBtn: document.getElementById('reportOkBtn')
    };

    if (typeof Chart !== 'undefined') {
        Chart.defaults.color = '#8b95a1';
        Chart.defaults.font.family = "'Outfit', 'Inter', -apple-system, sans-serif";
    }
}

function formatCurrency(amount) {
    if (isNaN(amount)) return '0원';
    return amount.toLocaleString('ko-KR') + '원';
}

function parseAmount(val) {
    if (!val) return 0;
    const str = val.toString().trim();
    const isNegative = str.includes('(') || str.includes('-');
    const cleaned = str.replace(/,/g, '').replace(/[^\d.]/g, '');
    let num = parseFloat(cleaned);
    if (isNaN(num)) return 0;
    return isNegative ? -num : num;
}

function parseUser(userStr) {
    if (!userStr || userStr === '-') return '미상';
    let u = userStr.trim();
    if (u === '뿌' || u === '쀼') return '부부';
    return u;
}

function getColorForString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) { hash = str.charCodeAt(i) + ((hash << 5) - hash); }
    const hue = Math.abs(hash) % 360;
    return `hsl(${hue}, 80%, 65%)`;
}

function getCategoryEmoji(cat) {
    if (cat.includes('식')) return '🍔';
    if (cat.includes('카페') || cat.includes('간식') || cat.includes('커피')) return '☕';
    if (cat.includes('주거') || cat.includes('관리비') || cat.includes('월세')) return '🏠';
    if (cat.includes('통신')) return '📱';
    if (cat.includes('교통') || cat.includes('택시') || cat.includes('버스')) return '🚌';
    if (cat.includes('쇼핑') || cat.includes('의복') || cat.includes('미용') || cat.includes('옷')) return '🛍️';
    if (cat.includes('건강') || cat.includes('의료') || cat.includes('병원')) return '💊';
    if (cat.includes('교육') || cat.includes('학습')) return '📚';
    if (cat.includes('문화') || cat.includes('여가') || cat.includes('여행')) return '🎬';
    if (cat.includes('경조사') || cat.includes('선물')) return '💌';
    if (cat.includes('금융') || cat.includes('이체')) return '💸';
    if (cat.includes('생활') || cat.includes('마트') || cat.includes('다이소') || cat.includes('홈플러스') || cat.includes('이마트')) return '🛒';
    return '💳';
}

function isFixedExpense(category, desc) {
    if (category.includes('통신') || category.includes('보험')) return true;
    for (let k of FIXED_KEYWORDS) {
        if (desc.includes(k)) return true;
    }
    return false;
}

function parseCSV(csvText) {
    return new Promise((resolve, reject) => {
        if (typeof Papa === 'undefined') return reject(new Error("PapaLoadFail"));
        Papa.parse(csvText, {
            header: false, skipEmptyLines: true,
            complete: results => resolve(results.data),
            error: err => reject(err)
        });
    });
}

async function fetchSheetData(sheetName) {
    const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&sheet=${sheetName}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error('HTTP err');
    const csvText = await response.text();
    const rows = await parseCSV(csvText);
    
    let startIndex = 0;
    if (rows.length > 0) {
        let firstExt = String(rows[0][0]).trim().toLowerCase();
        if (firstExt.includes('날짜') || firstExt.includes('date') || String(rows[0][2]).includes('분류')) startIndex = 1;
    }
    return rows.slice(startIndex);
}

async function loadDashboard(sheetName) {
    if (loadingOverlay) loadingOverlay.classList.add('active');
    
    try {
        const rows = await fetchSheetData(sheetName);
        processMainDashboard(rows, sheetName);
        loadTrendData();
    } catch (err) {
        handleDataError('데이터 연결에 실패했어요.');
    } finally {
        if (loadingOverlay) setTimeout(() => loadingOverlay.classList.remove('active'), 500);
    }
}

function processMainDashboard(rows, sheetName) {
    if (!rows || rows.length === 0) {
        handleDataError('내역이 없습니다.'); return;
    }

    currentDailyMap = {};
    const parts = sheetName.split('.');
    currentSheetYearMonth = parts.length > 1 ? `${parts[1]}월` : '';
    const sheetYear = 2000 + parseInt(parts[0]);
    const sheetMonth = parseInt(parts[1]);
    const daysInMonth = new Date(sheetYear, sheetMonth, 0).getDate();

    let tIncome = 0; let tExpense = 0;
    let maxExpAmount = 0; let maxExpDesc = '-';
    let maxCat = '';
    
    const catData = {};
    const userData = {};
    const dowData = [0,0,0,0,0,0,0]; // Sun to Sat
    const fixedExpenses = [];
    const wordFreq = {};
    
    let validTxCount = 0;
    let tableHtml = '';
    let latestDay = 0;

    rows.forEach(row => {
        if (row.length < 5) return;
        
        const rawDate = row[0] || '';
        const category = row[2] || '기타';
        const desc = row[3] || '내용 없음';
        const amount = parseAmount(row[4]);
        const user = parseUser(row[5]);
        
        if (amount === 0) return;
        validTxCount++;

        const isExpense = amount < 0;
        const absAmount = Math.abs(amount);

        const dParts = rawDate.split('-');
        let realDateObj = null;
        let dayInt = 0;
        if (dParts.length >= 3) {
            dayInt = parseInt(dParts[2]);
            realDateObj = new Date(parseInt(dParts[0]), parseInt(dParts[1])-1, dayInt);
            if (dayInt > latestDay) latestDay = dayInt; // tracking progress in month
        }

        if (isExpense) {
            tExpense += absAmount;
            if (absAmount > maxExpAmount) { maxExpAmount = absAmount; maxExpDesc = desc; maxCat = category; }

            catData[category] = (catData[category] || 0) + absAmount;
            userData[user] = (userData[user] || 0) + absAmount;

            const dayStr = dParts.length >= 3 ? dParts[2] : rawDate;
            if (!currentDailyMap[dayStr]) currentDailyMap[dayStr] = [];
            currentDailyMap[dayStr].push({ amount: absAmount, desc: desc, category: category, user: user });

            if (realDateObj) {
                dowData[realDateObj.getDay()] += absAmount;
            }

            if (isFixedExpense(category, desc)) {
                fixedExpenses.push({ date: rawDate, dayInt: dayInt, desc: desc, amount: absAmount });
            }

            // Word Cloud extracting
            const w = desc.trim();
            if (w.length >= 2) {
                const words = w.split(/\s+/);
                words.forEach(wd => {
                    const cleanW = wd.replace(/[^가-힣a-zA-Z0-9]/g, '');
                    if (cleanW.length >= 2 && !['결제','이체','송금','페이'].includes(cleanW)) {
                        wordFreq[cleanW] = (wordFreq[cleanW] || 0) + 1;
                    }
                });
            }
        } else {
            tIncome += absAmount;
        }

        const typeHtml = isExpense 
            ? `<span class="tag" style="background: rgba(240, 68, 82, 0.1); color: var(--accent-danger)">지출</span>` 
            : `<span class="tag" style="background: rgba(0, 201, 123, 0.1); color: var(--accent-success)">수입</span>`;
        const amountColor = isExpense ? 'var(--text-primary)' : 'var(--accent-success)';

        tableHtml += `
            <tr>
                <td style="color: var(--text-secondary); font-size: 0.95rem;">${rawDate}</td>
                <td><span class="tag">${category}</span></td>
                <td>${typeHtml}</td>
                <td class="desc-cell">${desc}</td>
                <td class="amount-cell right-align" style="color: ${amountColor};">${isExpense?'':'+'}${formatCurrency(absAmount)}</td>
            </tr>
        `;
    });

    els.totalIncome.innerText = formatCurrency(tIncome);
    els.totalExpense.innerText = formatCurrency(tExpense);
    els.maxExpenseAmount.innerText = formatCurrency(maxExpAmount);
    els.maxExpenseDesc.innerText = maxExpDesc;
    els.txCount.innerText = `${validTxCount}건`;
    if (validTxCount > 0) els.transactionBody.innerHTML = tableHtml;

    // Feature 5: Run-Rate 예측
    if (latestDay > 0 && latestDay < daysInMonth && tExpense > 0) {
        const pace = (tExpense / latestDay) * daysInMonth;
        els.predictedExpense.style.display = 'inline-block';
        els.predictedExpense.innerText = `지금 속도라면 월말엔 ${formatCurrency(Math.round(pace))} 소비 경고! 🚨`;
    } else {
        els.predictedExpense.style.display = 'none';
    }

    // Process Widgets
    renderCategoryList(limitCategories(catData, 5), tExpense);
    renderFixedExpenses(fixedExpenses, daysInMonth);
    renderCalendar(sheetName, currentDailyMap);
    renderWeekendAnalysis(dowData, tExpense);
    renderWordCloud(wordFreq);
    renderUserProgress(userData, tExpense);

    // Save report data globally
    let topSpender = Object.entries(userData).sort((a,b)=>b[1]-a[1])[0];
    let topSpenderName = topSpender ? topSpender[0] : '미상';
    let topCat = Object.entries(catData).sort((a,b)=>b[1]-a[1])[0];
    let topCatName = topCat ? topCat[0] : '';
    
    currentReportData = { tIncome, tExpense, maxExpDesc, maxCat, maxExpAmount, topSpenderName, topCatName, dowData };
}

// ========== FEATURES RENDERING ============ //

function limitCategories(dataObj, limit) {
    const entries = Object.entries(dataObj).sort((a,b) => b[1]-a[1]);
    if (entries.length <= limit) return dataObj;
    
    const result = {};
    for(let i=0; i<limit; i++) result[entries[i][0]] = entries[i][1];
    
    let othersSum = 0;
    for(let i=limit; i<entries.length; i++) othersSum += entries[i][1];
    if (othersSum > 0) result['기타'] = (result['기타'] || 0) + othersSum;
    
    return result;
}

function renderCategoryList(catData, totalExpense) {
    if (totalExpense === 0) {
        els.categoryBreakdown.innerHTML = '<p style="color:var(--text-muted); text-align:center; padding:1.5rem;">지출 데이터가 없어요.</p>';
        return;
    }
    const sorted = Object.entries(catData).sort((a,b) => b[1]-a[1]);
    let html = '';
    sorted.forEach(([cat, amt]) => {
        const p = totalExpense > 0 ? (amt/totalExpense)*100 : 0;
        const color = getColorForString(cat);
        const hexBg = `hsla(${color.match(/\d+/)[0]}, 80%, 65%, 0.12)`;
        html += `
        <div class="cat-row">
            <div class="cat-bg" style="width:0%; background:${hexBg};" data-w="${p}%"></div>
            <div class="cat-content">
                <span class="cat-emoji">${getCategoryEmoji(cat)}</span>
                ${cat} <span style="font-size:0.85rem; color:var(--text-secondary); margin-left:4px; font-weight:500;">${Math.round(p)}%</span>
            </div>
            <div class="cat-amt">${formatCurrency(amt)}</div>
        </div>`;
    });
    els.categoryBreakdown.innerHTML = html;
    setTimeout(() => {
        const bgs = els.categoryBreakdown.querySelectorAll('.cat-bg');
        bgs.forEach(b => b.style.width = b.getAttribute('data-w'));
    }, 100);
}

function renderFixedExpenses(fixedList, daysInMonth) {
    // List
    if (fixedList.length === 0) {
        els.fixedExpenseList.innerHTML = `<div class="recurring-item" style="color:var(--text-muted); justify-content:center; border:none; padding-top:2rem;">검색된 고정 지출이 없습니다.</div>`;
        els.fixedExpenseTotal.innerText = '총 0원';
        els.timelineContainer.innerHTML = '';
        return;
    }

    let h = ''; let tot = 0; let timelineHtml = '';
    
    // Timeline
    timelineHtml += `<div style="position:absolute; bottom:-25px; left:0; font-size:0.8rem; color:var(--text-muted); font-weight:600;">1일</div>`;
    timelineHtml += `<div style="position:absolute; bottom:-25px; right:0; font-size:0.8rem; color:var(--text-muted); font-weight:600;">말일</div>`;
    
    fixedList.forEach(item => {
        tot += item.amount;
        const d = item.date.split('-');
        const shortDate = d.length === 3 ? `${d[1]}.${d[2]}` : item.date;
        h += `
        <div class="recurring-item">
            <div class="r-info">
                <div class="r-icon">💳</div>
                <div>
                    <div class="r-desc">${item.desc}</div>
                    <span class="r-date">${shortDate} 결제됨</span>
                </div>
            </div>
            <div class="r-amt">${formatCurrency(item.amount)}</div>
        </div>`;
        
        if(item.dayInt && item.dayInt > 0 && daysInMonth > 0) {
            let pct = (item.dayInt / daysInMonth) * 100;
            timelineHtml += `
            <div class="timeline-pin" style="left:${pct}%;"></div>
            <div class="timeline-tooltip" style="left:${pct}%;">${item.desc} (초 ${item.dayInt}일)</div>
            `;
        }
    });

    els.timelineContainer.innerHTML = timelineHtml;
    els.fixedExpenseList.innerHTML = h;
    els.fixedExpenseTotal.innerText = `총 ${formatCurrency(tot)}`;
}

function renderWordCloud(wordFreq) {
    const entries = Object.entries(wordFreq).sort((a,b)=>b[1]-a[1]).slice(0, 15);
    if(entries.length === 0) {
        els.wordCloud.innerHTML = '<p style="color:var(--text-muted);">데이터가 충분하지 않아요.</p>'; return;
    }
    
    let html = '';
    const maxFreq = entries[0][1];
    entries.forEach(([word, freq]) => {
        // scale 1rem to 2rem based on freq
        let scale = 1 + (freq / maxFreq) * 1; 
        if (scale > 2) scale = 2;
        const color = getColorForString(word);
        html += `<span class="word-tag" style="font-size: ${scale}rem; color: ${color};">${word}</span>`;
    });
    els.wordCloud.innerHTML = html;
}

function renderWeekendAnalysis(dowData, totalExpense) {
    if(totalExpense === 0) { els.weekendAnalysis.innerHTML = ''; return; }
    
    let weekendAmt = dowData[0] + dowData[6];
    let weekdayAmt = totalExpense - weekendAmt;
    let weekendPct = Math.round((weekendAmt / totalExpense) * 100);
    let weekdayPct = 100 - weekendPct;

    let titleText = weekendPct > 40 ? "🔥 주말에 돈이 줄줄 새고 있어요!" : "☕ 평일 지출형 소비자시군요!";

    els.weekendAnalysis.innerHTML = `
        <h3 style="font-size:1.1rem; color:var(--text-primary); text-align:center; font-weight:700; margin-bottom:1rem;">${titleText}</h3>
        <div class="split-bar-container">
            <div class="split-weekday" style="width:0%;" data-w="${weekdayPct}%"></div>
            <div class="split-weekend" style="width:0%;" data-w="${weekendPct}%"></div>
        </div>
        <div class="split-details">
            <span>평일 ${weekdayPct}%</span>
            <span style="color:var(--accent-danger);">주말 ${weekendPct}%</span>
        </div>
    `;

    setTimeout(() => {
        const bg1 = els.weekendAnalysis.querySelector('.split-weekday');
        const bg2 = els.weekendAnalysis.querySelector('.split-weekend');
        if(bg1) bg1.style.width = bg1.getAttribute('data-w');
        if(bg2) bg2.style.width = bg2.getAttribute('data-w');
    }, 100);
}

// ========== CALENDAR ========== //

function renderCalendar(sheetName, dailyMap) {
    const parts = sheetName.split('.');
    if (parts.length < 2) return;
    const year = 2000 + parseInt(parts[0]);
    const month = parseInt(parts[1]);
    
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstDayIdx = new Date(year, month - 1, 1).getDay();
    
    let maxAmt = 0;
    for (let d=1; d<=daysInMonth; d++) {
        let sd = d < 10 ? '0'+d : String(d);
        let items = dailyMap[sd] || [];
        let tAmt = items.reduce((s,i) => s + i.amount, 0);
        if (tAmt > maxAmt) maxAmt = tAmt;
    }

    let hw = '';
    for(let i=0; i<firstDayIdx; i++) hw += `<div class="cal-box empty"></div>`;
    
    for(let d=1; d<=daysInMonth; d++) {
        let sd = d < 10 ? '0'+d : String(d);
        let items = dailyMap[sd] || [];
        items.sort((a,b) => b.amount - a.amount);
        
        let tAmt = items.reduce((s,i) => s + i.amount, 0);
        let wd = (firstDayIdx + d - 1) % 7;
        let cClass = wd === 0 ? 'sun' : (wd === 6 ? 'sat' : '');
        
        let p = '';
        if (tAmt > 0 && tAmt === maxAmt) { p = `<div class="cal-dot show" style="background:#f04452;"></div>`; } 
        else if (tAmt > 0) { p = `<div class="cal-dot show" style="background:#3182f6; opacity:0.3;"></div>`; }

        let lHtml = '';
        if (items.length > 0) {
            for(let i=0; i<Math.min(2, items.length); i++) lHtml += `<div class="cal-item">${items[i].desc}</div>`;
            if (items.length > 2) lHtml += `<div class="cal-item" style="color:var(--text-muted); background:transparent;">+${items.length-2}건</div>`;
        }
        
        let aHtml = tAmt > 0 ? `<div class="cal-amount">${formatCurrency(tAmt)}</div>` : '';

        hw += `
        <div class="cal-box pointer" data-day="${sd}" style="cursor: pointer;">
            ${p}
            <span class="cal-date ${cClass}">${d}</span>
            <div class="cal-list">${lHtml}</div>
            ${aHtml}
        </div>`;
    }

    els.calendarGrid.innerHTML = hw;
}

// ========== USER BREAKDOWN & TREND ============ //
function renderUserProgress(userData, totalExpense) {
    if (totalExpense === 0) {
        els.userBreakdown.innerHTML = '<p style="color:var(--text-muted)">지출 내역 한눈에 보기 준비중!</p>'; return;
    }
    const sorted = Object.entries(userData).sort((a,b) => b[1]-a[1]);
    let html = '';
    sorted.forEach(([u, amt]) => {
        const p = totalExpense>0 ? (amt/totalExpense)*100 : 0;
        html += `
        <div class="user-bar-container">
            <div class="user-header-info"><span>${u} <span class="pct">${Math.round(p)}%</span></span><span class="amount-cell">${formatCurrency(amt)}</span></div>
            <div class="progress-bg"><div class="progress-fill" style="width: 0%;" data-w="${p}%"></div></div>
        </div>`;
    });
    els.userBreakdown.innerHTML = html;
    setTimeout(() => {
        const fills = els.userBreakdown.querySelectorAll('.progress-fill');
        fills.forEach(f => f.style.width = f.getAttribute('data-w'));
    }, 100);
}

let isTrendLoaded = false;
async function loadTrendData() {
    if (isTrendLoaded) return;
    if (els.trendStatus) els.trendStatus.innerText = '동기화 중...';
    try {
        const tLbl = []; const iData = []; const eData = [];
        for (let sheet of ALL_MONTHS) {
            tLbl.push(sheet);
            let tI=0; let tE=0;
            try {
                const rows = await fetchSheetData(sheet);
                rows.forEach(r => {
                    if (r.length < 5) return;
                    const amount = parseAmount(r[4]);
                    if (amount < 0) tE += Math.abs(amount);
                    else if (amount > 0) tI += amount;
                });
            } catch (igno) {}
            iData.push(tI); eData.push(tE);
        }
        renderTrendChart(tLbl, iData, eData);
        isTrendLoaded = true;
        if (els.trendStatus) { els.trendStatus.innerText = '동기화 완료'; els.trendStatus.style.background = "rgba(0, 201, 123, 0.1)"; els.trendStatus.style.color = "var(--accent-success)"; }
    } catch (err) {
        if (els.trendStatus) els.trendStatus.innerText = '로드 실패';
    }
}

function renderTrendChart(labels, iData, eData) {
    if (typeof Chart === 'undefined') return;
    const ctx = document.getElementById('trendChart').getContext('2d');
    if (trendChartObj) trendChartObj.destroy();
    
    trendChartObj = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [
                { label: '지출', data: eData, borderColor: '#f04452', backgroundColor: 'rgba(240, 68, 82, 0.1)', borderWidth: 3, tension: 0.3, pointRadius: 5, pointHoverRadius: 7 },
                { label: '수입', data: iData, borderColor: '#00c97b', borderWidth: 3, tension: 0.3, pointRadius: 5, pointHoverRadius: 7 }
            ]
        },
        options: {
            responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
            plugins: { tooltip: { callbacks: { label: c => ` ${c.dataset.label}: ${formatCurrency(c.raw)}` }, borderRadius: 12 } },
            scales: { y: { display: false }, x: { grid: { display: false }, border: {display: false} } }
        }
    });
}

// ========== Modal Logic ========== //
function openDailyModal(dayStr) {
    const items = currentDailyMap[dayStr] || [];
    if (items.length === 0) return; 

    items.sort((a,b) => b.amount - a.amount);
    const dStrInt = parseInt(dayStr);
    els.modalDateTitle.innerText = `${currentSheetYearMonth} ${dStrInt}일 소비 내역`;

    let html = ''; let tAmt = 0;
    items.forEach(item => {
        tAmt += item.amount;
        html += `
        <div class="recurring-item" style="padding: 0.8rem 0; border-bottom: 1px solid var(--border-color);">
            <div class="r-info">
                <div class="r-icon" style="background: rgba(0,0,0,0.04); color: var(--text-primary); border-radius: 50%; width: 36px; height: 36px; font-size: 1.1rem;">
                    ${getCategoryEmoji(item.category)}
                </div>
                <div>
                    <div class="r-desc" style="font-size: 1.05rem;">${item.desc}</div>
                    <span class="r-date" style="background: transparent; padding: 0; color: var(--text-secondary);">${item.category} • ${item.user}</span>
                </div>
            </div>
            <div class="r-amt" style="font-size: 1.15rem;">${formatCurrency(item.amount)}</div>
        </div>`;
    });

    els.modalItemList.innerHTML = html;
    els.modalTotalAmt.innerText = formatCurrency(tAmt);
    els.dailyDetailModal.classList.add('active');
}

function closeModals() {
    els.dailyDetailModal.classList.remove('active');
    els.reportModal.classList.remove('active');
}

// AI Report Builder
function generateFinancialReport() {
    const r = currentReportData;
    if(!r || Object.keys(r).length === 0) return;
    
    let net = r.tIncome - r.tExpense;
    let netMsg = net >= 0 ? `무려 <b>${formatCurrency(net)}의 흑자</b>를 달성했어요! 절약 요정이시군요! 💸` : `앗, <b>${formatCurrency(Math.abs(net))} 적자</b>입니다. 지출 방어가 조금 더 필요해요! 🥵`;
    
    let weekendAmt = r.dowData[0] + r.dowData[6];
    let weekendStr = (weekendAmt / r.tExpense) > 0.4 ? "주말에 외식이나 나들이를 잦게 다니셨나 봐요." : "평일에 알차게 지갑을 여셨군요.";

    let maxExpStr = r.maxExpAmount > 0 ? `가장 큰 타격은 <b>${r.maxExpDesc}</b>(${formatCurrency(r.maxExpAmount)}) 였네요.` : "";

    let html = `
        이번 달 두 분은 총 <b>${formatCurrency(r.tIncome)}</b>을 벌고 <b>${formatCurrency(r.tExpense)}</b>을 썼습니다. 
        <br><br>${netMsg}<br><br>
        소비 대장은 <b>${r.topSpenderName}님</b>으로 나타났으며, 주로 <b>${r.topCatName}</b> 카테고리에서 지갑이 열렸습니다. 
        ${maxExpStr} ${weekendStr}<br><br>
        다음 달은 조금 더 체계적인 예산으로 안전 은행을 만들어가길 응원할게요! 👏👏
    `;

    els.reportContent.innerHTML = html;
    els.reportModal.classList.add('active');
}

function setupEventListeners() {
    if (monthSelect) { monthSelect.addEventListener('change', (e) => loadDashboard(e.target.value)); }
    if (els.modalCloseBtn) els.modalCloseBtn.addEventListener('click', closeModals);
    if (els.reportBtn) els.reportBtn.addEventListener('click', generateFinancialReport);
    if (els.reportCloseBtn) els.reportCloseBtn.addEventListener('click', closeModals);
    if (els.reportOkBtn) els.reportOkBtn.addEventListener('click', closeModals);
    
    // Dimmed bg close
    document.querySelectorAll('.modal-overlay').forEach(ov => {
        ov.addEventListener('click', (e) => {
            if (e.target === ov) closeModals();
        });
    });

    if (els.calendarGrid) {
        els.calendarGrid.addEventListener('click', (e) => {
            const box = e.target.closest('.cal-box');
            if (box && !box.classList.contains('empty')) {
                const day = box.getAttribute('data-day');
                if (day) openDailyModal(day);
            }
        });
    }
}

function handleDataError(msg = '') {
    if (!els.totalIncome) return;
    els.totalIncome.innerText = '0원'; els.totalExpense.innerText = '0원';
    els.maxExpenseAmount.innerText = '0원'; els.maxExpenseDesc.innerText = '-';
    els.txCount.innerText = '0건'; els.userBreakdown.innerHTML = '';
    
    const displayMsg = msg || `로컬 파일(file://) 보안 정책. <b>VS Code Live Server</b> 나 <b>Github Pages</b>를 이용해주세요.`;
    els.transactionBody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding: 4rem; color: var(--text-secondary); line-height:1.8;">${displayMsg}</td></tr>`;
}

document.addEventListener('DOMContentLoaded', () => {
    initGlobals();
    setupEventListeners();
    if (monthSelect) loadDashboard(monthSelect.value);
});
