import { describe, expect, it } from 'vitest'
import { parseDnfRoleResult, parseDnfServerSelectJs } from '../src/main/dnf/serverAndRole'

describe('DNF official server & role parsers', () => {
  it('parses Tencent DNFServerSelect.STD_DATA into region groups and servers', () => {
    const sampleJs = `
      if(!DNFServerSelect){var DNFServerSelect={};}
      DNFServerSelect.create=function(select_array, ext_opt_array, opt_array)
      {
          return new MultiSelect.create(select_array, opt_array||DNFServerSelect.STD_DATA, ext_opt_array||[]);
      }
      DNFServerSelect.STD_DATA=
      [
        {t:"广东", v:"21", opt_data_array:[
          {t: "广东一区",v: "1",status:"1", display:"1", opt_data_array:[]},
          {t: "广东二区",v: "15",status:"1", display:"1", opt_data_array:[]},
          {t: "隐藏测试服",v: "999",status:"0", display:"0", opt_data_array:[]}
        ]},
        {t:"上海", v:"23", opt_data_array:[
          {t: "上海一区",v: "3",status:"1", display:"1", opt_data_array:[]}
        ]}
      ];
    `

    const regions = parseDnfServerSelectJs(sampleJs)
    expect(regions).toHaveLength(2)
    expect(regions[0].name).toBe('广东')
    expect(regions[0].servers).toEqual([
      { id: '1', name: '广东一区', status: '1' },
      { id: '15', name: '广东二区', status: '1' }
    ])
    expect(regions[1].servers[0]).toEqual({ id: '3', name: '上海一区', status: '1' })
  })

  it('parses Tencent ACI DNF role query response with URL-encoded Chinese names', () => {
    const raw = `var query_role_result_170000={retCode:0,msg:'ok',serial_num:'AMS-DNF-123',data:'result=0&msg=2|10001 ${encodeURIComponent('剑魂主C')} 0 110|10002 ${encodeURIComponent('奶爸小号')} 4 110|'}`

    const parsed = parseDnfRoleResult(raw, '1')
    expect(parsed.ok).toBe(true)
    expect(parsed.roles).toEqual([
      { roleId: '10001', roleName: '剑魂主C', roleJob: '0', roleLevel: '110' },
      { roleId: '10002', roleName: '奶爸小号', roleJob: '4', roleLevel: '110' }
    ])
  })

  it('handles empty server and unauthenticated ACI responses gracefully', () => {
    const emptyRes = parseDnfRoleResult(
      `var query_role_result_1={retCode:0,msg:'ok',data:'result=0&msg=0|'}`,
      '15'
    )
    expect(emptyRes.ok).toBe(true)
    expect(emptyRes.roles).toEqual([])

    const unauthRes = parseDnfRoleResult(
      `var query_role_result_2={retCode:-1019,msg:'未登录',data:''}`,
      '15'
    )
    expect(unauthRes.ok).toBe(false)
    expect(unauthRes.message).toContain('未登录')
  })
})
