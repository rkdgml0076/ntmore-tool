document.addEventListener('keydown', function (e) {
  if (e.keyCode === 123) { e.preventDefault(); alert('Error'); }
  if (e.ctrlKey && e.shiftKey && (e.keyCode === 73 || e.keyCode === 74 || e.keyCode === 67)) { e.preventDefault(); alert('Error'); }
  if (e.ctrlKey && e.keyCode === 85) { e.preventDefault(); alert('Error'); }
});

document.querySelector('label[for="excelInput"]').addEventListener('click', () => {
  const input = document.getElementById('excelInput');
  input.value = '';
});
/*통합*/
const SITE_OPTIONS = {
  api: [
    ['goyang', '고양시'],
    ['gochang', '고창군'],
    ['gunpo', '군포시'],
    ['gimje', '김제시'],
    ['gimhae', '김해시'],
    ['namhae', '남해군'],
    ['asan', '아산시'],
    ['yangsan', '양산시'],
    ['uijeongbu', '의정부시'],
    ['hadong', '하동군'],
    ['haman', '함안군']
  ],
  new: [
    ['gimhae', '김해시']
  ]
};

let latestNodesData = null;
let nodesDataList = [];
let parsedRows = [];

function getApiMode() {
  return document.querySelector('input[name="apiMode"]:checked')?.value === 'new' ? 'new' : 'api';
}

function buildApiUrl(grtId, siteId) {
  if (getApiMode() === 'new') {
    return `http://211.34.194.70:9000/sampledata?grtId=${encodeURIComponent(grtId)}&siteId=${encodeURIComponent(siteId)}`;
  }
  return `https://dfm-ct.watergrid.kr/api?grtId=${encodeURIComponent(grtId)}&siteId=${encodeURIComponent(siteId)}`;
}

function fillSiteOptions(mode) {
  const current = document.getElementById('siteIdInput') || document.getElementById('siteIdInput_editable');
  const select = document.createElement('select');
  select.id = 'siteIdInput';
  SITE_OPTIONS[mode].forEach(([value, text]) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
  });
  if (current) current.replaceWith(select);
  makeEditable(select);
}

function updateModeUi() {
  const mode = getApiMode();
  const eyebrow = document.getElementById('apiEyebrow');
  if (eyebrow) eyebrow.textContent = mode === 'new' ? 'NEW_API' : 'API';
  fillSiteOptions(mode);
}

async function fetchDataFor(grtId, siteId) {
  const url = buildApiUrl(grtId, siteId);
  document.getElementById("urlDisplay").innerHTML = `<a href="${url}" target="_blank">${url}</a>`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const result = await resp.json();
    latestNodesData = { inputGrt: grtId, inputSite: siteId, result };
    nodesDataList.push(latestNodesData);
    document.getElementById("output").textContent = JSON.stringify(latestNodesData, null, 2);
    return latestNodesData;
  } catch (err) {
    alert("데이터를 불러오는 중 오류가 발생했습니다: " + err.message);
    return { inputGrt: grtId, inputSite: siteId, error: err.message };
  }
}

function makeEditable(selectEl) {
  const handler = function (event) {
    const sel = event.currentTarget;
    const currentValue = sel.value;
    const currentText = sel.options[sel.selectedIndex]?.text || '';

    const input = document.createElement('input');
    input.type = 'text';
    input.value = currentText;
    input.id = sel.id + '_editable';
    input.style.minWidth = (sel.offsetWidth || 160) + 'px';

    sel.replaceWith(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        input.blur();
      } else if (e.key === 'Escape') {
        restoreSelect(sel, currentValue, currentText);
      }
    });

    input.addEventListener('blur', () => {
      const newValueRaw = input.value.trim();
      const newValue = newValueRaw;
      const newSelect = sel.cloneNode(true);

      if (newValue) {
        const existingOption = Array.from(newSelect.options).find(
          (opt) => opt.text === newValue || opt.value === newValue
        );

        if (existingOption) {
          newSelect.value = existingOption.value;
        } else {
          const addedOption = document.createElement('option');
          addedOption.value = newValue;
          addedOption.textContent = newValue;
          newSelect.insertBefore(addedOption, newSelect.firstChild);
          newSelect.value = addedOption.value;
        }
      } else {
        newSelect.value = currentValue;
      }

      input.replaceWith(newSelect);
      makeEditable(newSelect);
    });

    function restoreSelect(originalSelect, value, text) {
      const restored = originalSelect.cloneNode(true);
      restored.value = value;
      const maybeInput = document.getElementById(originalSelect.id + '_editable');
      if (maybeInput) maybeInput.replaceWith(restored);
      makeEditable(restored);
    }
  };

  selectEl.removeEventListener('dblclick', handler);
  selectEl.addEventListener('dblclick', handler);
}

const params = new URLSearchParams(window.location.search);
if (params.get('server') === 'new') {
  const newMode = document.querySelector('input[name="apiMode"][value="new"]');
  if (newMode) newMode.checked = true;
}

document.querySelectorAll('input[name="apiMode"]').forEach((input) => {
  input.addEventListener('change', updateModeUi);
});

updateModeUi();

function downloadTemplate() {
  let worksheetData = [
    ["IMEI", "지자체"], ["865343071819914", "고창군"], ["355800490911801", "김제시"], ["869692067499248", "의정부시"]
  ];
  let ws = XLSX.utils.aoa_to_sheet(worksheetData);
  let wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "ImportTemplate");
  XLSX.writeFile(wb, "import_template.xlsx");
}

document.getElementById('fetchBtn').addEventListener('click', async () => {
  const grtId = document.getElementById('grtIdInput').value.trim();
  const siteField = document.getElementById('siteIdInput') || document.getElementById('siteIdInput_editable');
  const siteId = siteField.value.trim();
  if (!grtId || !siteId) {
    alert("IMEI를 입력하고 지자체를 선택하세요.");
    return;
  }
  await fetchDataFor(grtId, siteId);
});

document.getElementById('excelInput').addEventListener('change', function(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(ev) {
    const data = new Uint8Array(ev.target.result);
    const wb = XLSX.read(data, { type: 'array' });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const raw = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    const imeiKeys = ['imei','IMEI','grtId','grt_id','grt id','grt','grtid','grtId'];
    const siteKeys = ['site','siteId','site_id','site id','지자체','siteid','site_id','siteName','site_name','site name'];
    parsedRows = raw.map((row, idx) => {
      let imeiVal = '';
      let siteVal = '';
      for (const k of Object.keys(row)) {
        const kn = k.replace(/\s+/g,'').toLowerCase();
        if (imeiKeys.map(x=>x.toLowerCase().replace(/\s+/g,'')).includes(kn)) imeiVal = row[k];
        if (siteKeys.map(x=>x.toLowerCase().replace(/\s+/g,'')).includes(kn)) siteVal = row[k];
      }
      if (!imeiVal && (row['IMEI'] || row['imei'] || row['grtId'] || row['grt_id'])) {
        imeiVal = row['IMEI'] || row['imei'] || row['grtId'] || row['grt_id'];
      }
      if (!siteVal && (row['site'] || row['siteId'] || row['site_id'])) {
        siteVal = row['site'] || row['siteId'] || row['site_id'];
      }
      return {
        original: row,
        site: String(siteVal).trim(),
        imei: String(imeiVal).trim(),
        index: idx
      };
    });

    renderParsedTable();
  };
  reader.readAsArrayBuffer(file);
});

function renderParsedTable() {
  const tbody = document.querySelector('#parsedTable tbody');
  const container = document.getElementById('parsedTableContainer');
  const help = document.getElementById('parsedTableHelp');
  tbody.innerHTML = '';
  parsedRows.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${i+1}</td>
      <td>${escapeHtml(r.site)}</td>
      <td>${escapeHtml(r.imei)}</td>
      <td>
        <button class="btn-primary small" data-idx="${i}" onclick="setAndFetch(${i})">단일 데이터 확인</button>
      </td>
    `;
    tbody.appendChild(tr);
  });
  const hasRows = parsedRows.length > 0;
  container.classList.toggle('is-visible', hasRows);
  if (help) help.hidden = !hasRows;
}

function escapeHtml(s) {
  if (s === undefined || s === null) return '';
  return String(s).replace(/[&<>"']/g,function(m){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m];});
}

async function setAndFetch(idx) {
  const row = parsedRows[idx];
  if (!row) { alert("해당 행을 찾을 수 없습니다."); return; }

  document.getElementById('grtIdInput').value = row.imei || '';
  const select = document.getElementById('siteIdInput');
  let setted = false;
  if (row.site && select) {
    for (let i=0;i<select.options.length;i++){
      if (select.options[i].value.toLowerCase() === String(row.site).toLowerCase()){
        select.selectedIndex = i; setted = true; break;
      }
    }
    if (!setted) {
      for (let i=0;i<select.options.length;i++){
        if (select.options[i].text.toLowerCase() === String(row.site).toLowerCase()){
          select.selectedIndex = i; setted = true; break;
        }
      }
    }
  }

  let finalSite = setted ? select.options[select.selectedIndex].value : (row.site || select?.value);
  const imei = row.imei || document.getElementById('grtIdInput').value;
  if (!imei || !finalSite) {
    alert("IMEI 또는 지자체 값이 없습니다. Excel 데이터를 확인하세요.");
    return;
  }
  await fetchDataFor(imei, finalSite);
}

document.getElementById('fetchAllBtn').addEventListener('click', async () => {
  if (!parsedRows || parsedRows.length === 0) {
    alert("Excel 파일을 먼저 선택하세요.");
    return;
  }
  if (!confirm(`총 ${parsedRows.length}건을 순차적으로 호출합니다. 진행할까요?`)) return;

  const btn = document.getElementById('fetchAllBtn');
  btn.disabled = true;

  const progressContainer = document.getElementById('progressContainer');
  const bar = document.getElementById('progressBar');
  const text = document.getElementById('progressText');

  if (!progressContainer || !bar || !text) {
    alert("진행률 표시 요소가 존재하지 않습니다.");
    btn.disabled = false;
    return;
  }

  progressContainer.style.display = 'block';
  nodesDataList = [];

  for (let i = 0; i < parsedRows.length; i++) {
    const { imei, site } = parsedRows[i];

    if (!imei) {
      nodesDataList.push({ inputGrt: imei, inputSite: site, error: 'IMEI missing' });
      continue;
    }

    let finalSite = site || document.getElementById('siteIdInput')?.value;
    const select = document.getElementById('siteIdInput');
    if (select) {
      let found = false;
      for (let j = 0; j < select.options.length; j++) {
        if (select.options[j].value.toLowerCase() === String(finalSite).toLowerCase()) {
          finalSite = select.options[j].value;
          found = true;
          break;
        }
      }
      if (!found) {
        for (let j = 0; j < select.options.length; j++) {
          if (select.options[j].text.toLowerCase() === String(finalSite).toLowerCase()) {
            finalSite = select.options[j].value;
            found = true;
            break;
          }
        }
      }
    } else if (!finalSite) {
      nodesDataList.push({ inputGrt: imei, inputSite: finalSite, error: 'Site missing' });
      continue;
    }

    try {
      await fetchDataFor(imei, finalSite);
    } catch (err) {
      nodesDataList.push({
        inputGrt: imei,
        inputSite: finalSite,
        error: err?.message || String(err)
      });
    }

    const percent = Math.round(((i + 1) / parsedRows.length) * 100);
    bar.style.width = percent + '%';
    text.textContent = `${percent}% (${i + 1}/${parsedRows.length})`;
  }

  btn.disabled = false;
  alert('데이터 불러오기가 완료되었습니다. "4. 결과 데이터 다운로드"를 눌러 Excel로 저장하세요.');
});

document.getElementById('downloadAllResults').addEventListener('click', () => {
  if (!nodesDataList || nodesDataList.length === 0) { alert('저장할 결과가 없습니다. 먼저 데이터를 불러오세요.'); return; }
  const flat = nodesDataList.map((item, idx) => {
    const nodes = item.result?.nodes || {};
    const isError = Number(nodes.msrError) === 1;

    return {
      idx: idx + 1,
      지자체: item.inputSite || '',
      IMEI: item.inputGrt || '',
      IMSI: nodes.imsi || '',
      검침날짜: nodes.date || '',
      일련번호: nodes.msrNo || '',
      SW: nodes.msrFw || '',
      배터리: nodes.msrVolt ?? '',
      RSRP: nodes.rsrp ?? '',
      RSRQ: nodes.rsrq ?? '',
      SINR: nodes.snr ?? '',
      검침이상: nodes.msrError ?? '',
      검침값: isError ? '검침이상' : (nodes.msrValue ?? ''),
      계량기번호: isError ? '검침이상' : (nodes.meterNo || ''),
      Ber: nodes.ber || '',
    };
  });
  const ws = XLSX.utils.json_to_sheet(flat);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'AllResults');
  const now = new Date();
  const dateStr = now.toISOString().slice(0, 19).replace(/[-T:]/g, '');
  XLSX.writeFile(wb, `AllResults_${dateStr}.xlsx`);
});
