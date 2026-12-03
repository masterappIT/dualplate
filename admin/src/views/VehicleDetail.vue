<template>
  <template v-if="selectedVehicle">
  <div class="page-heading">
    <div>
      <button class="back" @click="view = 'plates'">← 返回牌照</button>
      <h1><PlateChip :plate="selectedVehicle.plate" :route="selectedVehicle.route" /></h1>
      <p>
        {{ selectedVehicle.route }} · {{ selectedVehicle.origin }} ·
        {{ selectedVehicle.type }} ·
        {{ customerName(selectedVehicle.customer_id) }}<template v-if="selectedVehicle.retired_on">
        · {{ selectedVehicle.retired_on }} 已換車，保留作記錄，不再提醒</template>
      </p>
    </div>
    <div class="heading-actions">
      <button class="button outline" @click="modal = 'inspection'">
        ＋ 驗車</button
      >
    </div>
  </div>
  <VehicleDocuments :vehicle-id="selectedVehicle.id" @saved="showSuccess" @error="showError" @updated="documentsUpdated" />
  <section class="panel vehicle-data-panel">
    <div class="panel-head">
      <div>
        <h2>車輛資料</h2>
        <p>港澳首次註冊日期用於內地驗車推算；製造年份用於核對香港 6 年以上私家車年檢。</p>
      </div>
    </div>
    <div class="form-grid">
      <Field label="港澳首次註冊日期"><DateInput v-model="vehicleForm.firstRegisteredOn" label="港澳首次註冊日期" /></Field>
      <Field label="來源地"><Select v-model="vehicleForm.origin" :options="['香港', '澳門', '內地']" /></Field>
      <Field label="車牌" required><TextInput v-model="vehicleForm.plate" /></Field>
      <Field label="廠牌"><TextInput v-model="vehicleForm.brand" /></Field>
      <Field label="型號"><TextInput v-model="vehicleForm.model" /></Field>
      <Field label="車架號"><TextInput v-model="vehicleForm.vin" /></Field>
      <Field label="製造年份"><TextInput v-model="vehicleForm.manufacturedYear" type="number" /></Field>
      <Field label="備註"><TextInput v-model="vehicleForm.notes" /></Field>
    </div>
    <button class="button primary" @click="saveVehicle">儲存車輛</button>
  </section>
  <ExpiryPanel
    :key="expiryKey"
    owner-type="vehicle"
    :owner-id="selectedVehicle.id"
    @saved="showSuccess"
    @error="showError"
  />
  <section class="panel">
      <div class="panel-head">
        <div>
          <h2>驗車與官方核對</h2>
          <p>{{ selectedVehicle.origin === '澳門' ? '澳門驗車（交通事務局定期檢驗）' : '香港驗車（續香港牌照前年檢）' }}與內地驗車（6 年免檢／上線檢驗）分開記錄；不適用的要求由專員確認。</p>
        </div>
      </div>
      <p v-if="hkOverSixNotice" class="hk-inspection-notice" role="status">
        <Tag tone="warning">香港年檢</Tag> {{ hkOverSixNotice }}
      </p>
      <div
        v-for="i in selectedVehicle.inspections"
        :key="i.id"
        class="record-row"
      >
        <div>
          <div class="inspection-title-row">
            <Tag :tone="i.jurisdiction === '內地' ? 'info' : i.jurisdiction === '香港' ? 'warning' : 'neutral'">{{ i.jurisdiction ? `${i.jurisdiction}驗車` : '未分類' }}</Tag>
            <strong>{{ i.title }}</strong>
          </div>
          <small
            >預約：{{ i.appointment_on || "待安排" }} · 來源：{{
              i.source_id || "待核對"
            }}</small
          >
        </div>
        <select
          aria-label="驗車狀態"
          :value="i.status"
          @change="updateInspection(i, $event.target.value)"
        >
          <option>待預約</option>
          <option>已預約</option>
          <option>檢驗中</option>
          <option>合格</option>
          <option>不合格</option>
          <option>不適用</option>
        </select>
      </div>
      <div v-if="!selectedVehicle.inspections?.length" class="empty">
        暫時沒有驗車安排
      </div>
      <div
        v-for="g in selectedVehicle.inspectionGuidance"
        :key="g.label"
        class="guidance"
      >
        <Tag v-if="g.jurisdiction" :tone="g.jurisdiction === '內地' ? 'info' : 'neutral'">{{ g.jurisdiction }}</Tag>
        <span class="badge" :class="g.state === 'required' ? 'amber' : ''">{{
          g.state === "required"
            ? "須辦"
            : g.state === "review"
              ? "待核實"
              : "條件式"
        }}</span
        ><span
          >{{ g.label }}
          <a
            v-if="g.sourceId"
            :href="sources.find((s) => s.id === g.sourceId)?.url"
            target="_blank"
            rel="noopener"
            class="text-link"
            >官方依據 ↗</a
          ></span
        >
      </div>
  </section>
  </template>
  <div v-else class="panel empty" role="status">正在載入車輛資料…</div>
</template>
<script setup>
import { useAdminStore } from "../store";
import { computed, ref } from "vue";
import ExpiryPanel from "../components/ExpiryPanel.vue";
import VehicleDocuments from "../components/business/VehicleDocuments.vue";
import PlateChip from '../components/ui/PlateChip.vue';
import Tag from '../components/ui/Tag.vue';
import Field from '../components/ui/Field.vue';
import DateInput from '../components/ui/DateInput.vue';
import Select from '../components/ui/Select.vue';
import TextInput from '../components/ui/TextInput.vue';
const {
  view,
  selectedVehicle,
  customerName,
  modal,
  vehicleForm,
  saveVehicle,
  showSuccess,
  showError,
  updateInspection,
  sources,
  openVehicle,
} = useAdminStore();
// 證件辨識可能填入了車架號碼、品牌等和香港牌照到期日：重新載入車輛資料與到期項目
const expiryKey = ref(0);
const hkOverSixNotice = computed(() => {
  const v = selectedVehicle.value;
  if (!v || v.origin !== '香港' || v.type !== '私家車' || !v.manufactured_year) return '';
  const year = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Hong_Kong', year: 'numeric' }).format(new Date()));
  const mfg = Number(v.manufactured_year);
  return mfg > 1900 && year - mfg >= 6 ? `此車製造年份 ${mfg}（已滿 6 年），香港車輛牌照續期前須先辦香港年檢。` : '';
});
async function documentsUpdated() {
  await openVehicle(selectedVehicle.value);
  expiryKey.value += 1;
}
</script>
<style scoped>
.hk-inspection-notice { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0 0 12px; padding: 10px 12px; border: 1px solid var(--border); background: var(--surface); }
.inspection-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
</style>
