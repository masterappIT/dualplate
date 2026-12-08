<template>
  <view class="page">
    <text class="intro">{{ selfManaged ? '未來半年要辦的事，由你自行管理；如需代辦，可按「申請代辦」。' : '未來半年要辦的事。標了「自行辦理」的由你自己辦，其他由我們在到期前安排。' }}</text>
    <view class="chips"><text v-for="f in filters" :key="f.id" class="chip" :class="{active:filter===f.id}" @click="filter=f.id">{{ f.name }}</text></view>
    <view v-for="(item,index) in visible" :key="index" class="list-card row" @click="open(item)">
      <view class="grow"><text class="list-title">{{ item.name }}</text><text v-if="item.inProgress" class="pill progress-tag" :class="progressTone(item)">{{ progressText(item) }}</text><text v-else-if="showSelfTag(item)" class="who">{{ selfHandled }}</text><text v-if="item.inProgress?.kind === 'light' && item.inProgress.note" class="list-sub">進度：{{ item.inProgress.note }}</text><text class="list-sub">{{ item.ownerLabel }}{{ item.detail ? ' · '+detailText(item.detail) : '' }}</text><text v-if="!item.inProgress && canEntrust(item)" class="link entrust" @click.stop="startEntrust(item)">申請代辦 ›</text></view>
      <DueDate :date="item.dueOn" :days="item.daysLeft" :level="item.inProgress ? 'muted' : item.level" />
    </view>
    <view v-if="loaded && !visible.length" class="card empty">沒有需要留意的到期項目</view>
  </view>
</template>
<script setup>
import { ref, computed } from 'vue'
import { onShow } from '@dcloudio/uni-app'
import { api, getUser, openPlate, detailText, selfHandled, isSelfManaged, canEntrust, startEntrust, showSelfTag, clientStage } from '../../lib/api'
const selfManaged=isSelfManaged()
const items=ref([]),filter=ref(''),loaded=ref(false)
const filters=[{id:'',name:'全部'},{id:'plate',name:'牌照'},{id:'vehicle',name:'車輛'},{id:'company',name:'公司'}]
const visible=computed(()=>items.value.filter(item=>!filter.value||item.ownerType===filter.value))
function progressTone(item){return item.inProgress?.kind==='work_order'&&item.inProgress.status==='需要你提供資料'?'amber':'blue'}
function progressText(item){const p=item.inProgress;if(!p)return '';const prefix=selfManaged?'代辦中':'顧問代辦中';if(p.kind==='work_order'){const detail=p.status==='需要你提供資料'?'等你補件':clientStage(p.stage);return detail?`${prefix} · ${detail}`:prefix}return prefix}
async function load(){if(!getUser())return uni.navigateTo({url:'/pages/login/login'});try{items.value=(await api('/my/overview')).deadlines}catch(e){uni.showToast({title:e.message,icon:'none'})}finally{loaded.value=true}}
function open(item){if(item.inProgress?.kind==='work_order')return uni.navigateTo({url:'/pages/request-detail/request-detail?id='+encodeURIComponent(item.inProgress.requestId)});if(item.ownerType==='company')uni.navigateTo({url:'/pages/company-detail/company-detail?id='+encodeURIComponent(item.ownerId)});else if(item.plateId)openPlate(item.plateId)}
onShow(load)
import DueDate from '../../components/DueDate.vue'
</script>
<style scoped>
.entrust{display:block;margin-top:6px}
.progress-tag{display:inline-block;margin-top:4px;max-width:100%}
</style>
