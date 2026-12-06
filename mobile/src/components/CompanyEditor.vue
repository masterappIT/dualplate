<template>
  <view class="inline-editor">
    <template v-if="company.jurisdiction==='香港'">
      <text class="field-label">公司性質</text>
      <view class="chips type-chips">
        <text v-for="t in hkTypes" :key="t" class="chip" :class="{ active: form.companyType === t }" @click="form.companyType = t">{{ t }}</text>
      </view>
    </template>
    <text class="field-label">公司名稱</text><input class="field" v-model="form.name" :placeholder="company.jurisdiction==='內地' ? '按營業執照填寫（簡體字）' : company.jurisdiction==='香港' ? '按商業登記證填寫（無中文名可留空）' : '按商業登記證填寫'"/>
    <template v-if="company.jurisdiction==='香港'"><text class="field-label">英文名稱{{ form.companyType==='無限公司' ? '（選填）' : '' }}</text><input class="field" v-model="form.nameEn" :placeholder="form.companyType==='無限公司' ? '如有英文名稱可填寫' : '按公司註冊證書填寫'"/></template>
    <text class="field-label">{{ regLabel }}</text><input class="field num" v-model="form.registrationNo" :placeholder="'按證件填寫'+regLabel"/>
    <template v-if="company.jurisdiction==='香港' && form.companyType!=='無限公司'">
      <view class="lookup-box">
        <button class="btn-sm" :disabled="lookingUp" @click="lookup">{{ lookingUp ? '查詢中…' : '向公司註冊處查詢並套用' }}</button>
        <text class="subtle lookup-hint">填了 8 位商業登記號碼會按號碼查，未填時按中文或英文名稱查。</text>
        <text v-if="lookupError" class="lookup-error">{{ lookupError }}</text>
        <text v-if="lookupMatches.length > 1" class="subtle">找到 {{ lookupMatches.length }} 間存續公司，請核對後套用：</text>
        <view v-for="(item, idx) in lookupMatches" :key="(item.registrationNo || '') + ':' + idx" class="lookup-result">
          <text class="lookup-title">{{ item.name || item.englishName }}</text>
          <text class="subtle num">商業登記號碼：{{ item.registrationNo || '—' }}</text>
          <text class="subtle">英文名稱：{{ item.englishName || '—' }}</text>
          <text class="subtle num">成立日期：{{ item.incorporatedOn || '—' }}</text>
          <button class="btn-sm solid lookup-apply" @click="applyLookup(item)">套用查詢結果</button>
        </view>
      </view>
      <text class="field-label">公司編號</text><input class="field num" v-model="form.companyNumber" placeholder="公司註冊證書上的編號"/>
    </template>
    <text class="field-label">成立日期</text>
    <picker mode="date" :value="form.incorporatedOn" @change="form.incorporatedOn=$event.detail.value"><view class="field picker"><text>{{ form.incorporatedOn || '選擇日期' }}</text><text class="chev">›</text></view></picker>
    <template v-if="company.jurisdiction==='內地'"><text class="field-label">納稅人類型</text>
      <picker :range="taxpayerTypes" @change="form.taxpayerType=taxpayerTypes[Number($event.detail.value)]"><view class="field picker"><text>{{ form.taxpayerType || '選擇類型' }}</text><text class="chev">›</text></view></picker></template>
    <text class="subtle editor-note">{{ forMode('修改後立即生效，你的顧問會再核對。','修改後立即生效。') }}</text>
    <view class="editor-actions"><button class="btn-sm" @click="emit('close')">取消</button><button class="btn-sm solid" :disabled="saving" @click="save">{{ saving ? '正在儲存…' : '儲存公司資料' }}</button></view>
    <wd-message-box selector="company-editor" />
  </view>
</template>
<script setup>
import { useConfirm } from '../lib/choice'
const confirmBox=useConfirm('company-editor')
import { ref,computed } from 'vue'
import { api,forMode } from '../lib/api'
// 客戶自行修改公司資料：只送出該司法區有的欄位（納稅人類型只屬內地公司）
const props=defineProps({company:{type:Object,required:true}})
const emit=defineEmits(['close','saved'])
const taxpayerTypes=['小規模納稅人','一般納稅人']
const hkTypes=['有限公司','無限公司']
const c=props.company
const form=ref({name:c.name||'',nameEn:c.nameEn||'',companyType:c.companyType||'有限公司',registrationNo:c.registrationNo||'',companyNumber:c.companyNumber||'',incorporatedOn:c.incorporatedOn||'',taxpayerType:c.taxpayerType||''})
const saving=ref(false)
const lookingUp=ref(false)
const lookupError=ref('')
const lookupMatches=ref([])
const regLabel=computed(()=>c.jurisdiction==='內地'?'統一社會信用代碼':c.jurisdiction==='澳門'?'商業登記編號':'商業登記號碼')
function payload(){const f=form.value,body={name:f.name,registrationNo:f.registrationNo,incorporatedOn:f.incorporatedOn};if(c.jurisdiction==='香港')Object.assign(body,{companyType:f.companyType,nameEn:f.nameEn,companyNumber:f.companyType==='無限公司'?'':f.companyNumber});if(c.jurisdiction==='內地'&&f.taxpayerType)body.taxpayerType=f.taxpayerType;return body}
async function lookup(){
  if(lookingUp.value)return
  lookupError.value='';lookupMatches.value=[]
  const registrationNo=String(form.value.registrationNo||'').trim()
  const name=String(form.value.name||'').trim()
  const nameEn=String(form.value.nameEn||'').trim()
  if(registrationNo&&!/^\d{8}$/.test(registrationNo)){lookupError.value='商業登記號碼須為 8 位數字';return}
  if(!registrationNo&&!name&&!nameEn){lookupError.value='請先填寫 8 位商業登記號碼或公司名稱';return}
  lookingUp.value=true
  try{
    const result=await api('/my/companies/hk-lookup','POST',{registrationNo,name,nameEn})
    lookupMatches.value=Array.isArray(result.matches)&&result.matches.length?result.matches:[result]
  }catch(e){lookupError.value=e.message||'查詢失敗，請稍後再試'}finally{lookingUp.value=false}
}
function applyLookup(item){
  if(!item)return
  form.value.registrationNo=item.registrationNo||form.value.registrationNo
  form.value.name=item.name||''
  form.value.nameEn=item.englishName||form.value.nameEn
  form.value.incorporatedOn=item.incorporatedOn||form.value.incorporatedOn
  lookupMatches.value=[];lookupError.value=''
  uni.showToast({title:'已套用查詢結果，請按儲存',icon:'none'})
}
async function save(){if(saving.value)return;saving.value=true;try{await api('/my/companies/'+c.id,'PATCH',payload());uni.showToast({title:forMode('已更新，顧問會再核對','已更新'),icon:'none'});emit('saved')}catch(e){
  // 內地公司名稱有繁體字時，伺服器給出簡體建議，讓客戶一鍵套用
  if(e.data?.suggestion)confirmBox.ask({title:'公司名稱要用簡體字',msg:'建議改為：'+e.data.suggestion,ok:'套用',cancel:'不用'}).then(r=>{if(r==='confirm')form.value.name=e.data.suggestion})
  else uni.showToast({title:e.message,icon:'none'})
}finally{saving.value=false}}
</script>
<style scoped>
.editor-note{margin-top:12px}
.type-chips{margin-bottom:4px}
.lookup-box{margin-top:12px;padding:12px;border:1px solid var(--rule);border-radius:var(--r-card);background:var(--card);display:flex;flex-direction:column;gap:8px}
.lookup-hint{margin:0}
.lookup-error{color:var(--overdue);font-size:var(--fs-meta);line-height:1.5}
.lookup-result{padding:10px;border:1px solid var(--rule);border-radius:var(--r-control);background:var(--paper);display:flex;flex-direction:column;gap:4px}
.lookup-title{font-weight:700;color:var(--ink);font-size:var(--fs-body)}
.lookup-apply{margin-top:6px}
</style>
