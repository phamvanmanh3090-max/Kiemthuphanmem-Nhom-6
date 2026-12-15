"""Kiểm tra logic offline bằng mock, tuyệt đối không gửi HTTP."""
import copy
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
import openpyxl
import requests
from run_tests import (Runner, Blocked, Redactor, HEADERS, ROOT, compare_response,
                       substitute, expand_json, export_report, read_cases)

class OfflineTests(unittest.TestCase):
    def case(self, request=None, expected=None, endpoint='/api/cart'):
        return {**dict.fromkeys(HEADERS, ''), 'Test Case ID':'OFFLINE', 'Chức năng':'Offline',
                'Method':'GET','API Endpoint':endpoint, 'request':request or {'auth':'none'},
                'expected':expected or {'status':200,'checks':[{'path':'ok','op':'equals','value':True}]}}

    def runner(self):
        runner = Runner('http://localhost:3000', {})
        runner.session.request = Mock(side_effect=AssertionError('HTTP is forbidden in offline tests'))
        self.addCleanup(runner.session.close)
        return runner

    def response(self, status, body):
        response = Mock(status_code=status)
        response.json.return_value = body
        return response

    def test_placeholders_keep_types_and_missing_blocks(self):
        self.assertEqual(substitute({'id':'{{id}}'}, {'id':7}), {'id':7})
        self.assertEqual(expand_json('{"id":{{id}}}'), {'id':'{{id}}'})
        with self.assertRaises(Blocked): substitute('{{absent}}', {})

    def test_http_and_body_both_required(self):
        expected = {'status':400,'checks':[{'path':'message','op':'contains','value':'invalid'}]}
        self.assertFalse(compare_response(400, {'message':'invalid data'}, expected))
        self.assertTrue(compare_response(200, {'message':'invalid data'}, expected))
        self.assertTrue(compare_response(400, {'message':'success'}, expected))
        with self.assertRaises(Blocked): compare_response(200, {}, {'status':200})

    def test_roles_and_absent_authorization(self):
        runner = self.runner()
        runner.context.update(customerEmail='test@example.com',customerPassword='secret')
        runner.session.request.side_effect = [self.response(200, {'token':'customer-jwt','user':{'role':'CUSTOMER','id':4},'customer':{'id':5}}), self.response(200, {'ok':True}), self.response(200,{'ok':True})]
        self.assertEqual(runner.execute(self.case({'auth':'customer'}))['Status'],'PASS')
        self.assertEqual(runner.context['customerToken'],'customer-jwt')
        self.assertEqual(runner.execute(self.case({'auth':'none'}))['Status'],'PASS')
        self.assertNotIn('Authorization',runner.session.request.call_args.kwargs['headers'])
        self.assertEqual(runner.token('customer'),'customer-jwt')
        self.assertEqual(runner.session.request.call_count,3)

    def test_wrong_login_role_blocks_main_request(self):
        runner = self.runner()
        runner.context.update(adminEmail='test@example.com',adminPassword='secret')
        runner.session.request.side_effect = [self.response(200,{'token':'x','user':{'role':'CUSTOMER'}})]
        result = runner.execute(self.case({'auth':'admin'}))
        self.assertEqual(result['Status'],'BLOCKED')
        self.assertEqual(len(result['Actual Output']),1)
        self.assertEqual(runner.session.request.call_count,1)

    def test_timeout_then_next_case_continues(self):
        runner = self.runner()
        runner.session.request.side_effect = [requests.Timeout('offline timeout'), self.response(200,{'ok':True})]
        self.assertEqual(runner.execute(self.case())['Status'],'ERROR')
        self.assertEqual(runner.execute(self.case())['Status'],'PASS')

    def test_blocked_sends_nothing(self):
        runner = self.runner()
        self.assertEqual(runner.execute(self.case({'blocked':'fixture missing'}))['Status'],'BLOCKED')
        runner.session.request.assert_not_called()

    def test_precondition_failure_records_real_trace(self):
        runner = self.runner()
        spec = {'before':[{'method':'GET','endpoint':'/api/cart','expected':{'status':200,'checks':[{'path':'items','op':'equals','value':[]}]}}]}
        runner.session.request.side_effect = [self.response(200,{'items':[{'id':1}]})]
        result = runner.execute(self.case(spec))
        self.assertEqual(result['Status'],'BLOCKED')
        self.assertEqual(len(result['Actual Output']),1)

    def test_postcondition_failure_is_fail(self):
        runner = self.runner()
        spec = {'after':[{'method':'GET','endpoint':'/api/cart','expected':{'status':200,'checks':[{'path':'ok','op':'equals','value':True}]}}]}
        runner.session.request.side_effect = [self.response(200,{'ok':True}), self.response(200,{'ok':False})]
        self.assertEqual(runner.execute(self.case(spec))['Status'],'FAIL')

    def test_capture_exact_cart_item(self):
        runner = self.runner()
        runner.context['variantId']=7
        runner.capture({'items':[{'id':1,'variant_id':3},{'id':2,'variant_id':7}]},
                       {'cartItemId':{'path':'items','where':{'variant_id':'{{variantId}}'},'field':'id'}})
        self.assertEqual(runner.context['cartItemId'],2)

    def test_cart_and_discount_formulas(self):
        expected = {'status':200,'checks':[{'path':'','op':'cart_totals'}]}
        cart = {'items':[{'unit_price':12,'quantity':2}], 'subtotal':24,'total_quantity':2}
        self.assertFalse(compare_response(200,cart,expected))
        cart['subtotal']=12
        self.assertTrue(compare_response(200,cart,expected))
        promo = {'valid':True,'promotion':{'discount_type':'PERCENT','discount_value':10,'max_discount':0},'subtotal':600000,'discount':60000,'shipping_fee':0,'total':540000}
        expected={'status':200,'checks':[{'path':'','op':'promotion_totals'}]}
        self.assertFalse(compare_response(200,promo,expected))
        promo['total']=600000
        self.assertTrue(compare_response(200,promo,expected))

    def test_report_redaction_counts_and_excel_injection(self):
        redactor=Redactor()
        redactor.learn({'password':'dont-leak','token':'secret-jwt'})
        results=[{**self.case(), 'Status':'PASS','Input':'{"password":"dont-leak"}',
                  'Actual Output':{'token':'secret-jwt','echo':'dont-leak'},
                  'Error Detail':'=HYPERLINK("bad")'}]
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'test_results.xlsx'
            counts,executed=export_report(results,path,1.2,redactor)
            self.assertEqual((counts['PASS'],executed),(1,1))
            book=openpyxl.load_workbook(path)
            self.assertEqual(book.sheetnames,['Test_Results','Summary'])
            self.assertEqual(book['Test_Results']['J2'].data_type,'s')
            self.assertEqual(book['Summary']['B9'].value,1)
            self.assertEqual(book['Summary']['B9'].number_format,'0.00%')
            all_text=str(list(book['Test_Results'].values))+path.with_suffix('.json').read_text(encoding='utf-8')
            self.assertNotIn('dont-leak',all_text)
            self.assertNotIn('secret-jwt',all_text)
            book.close()

    def test_nested_json_escaped_password_is_redacted(self):
        import json
        redactor = Redactor()
        password = 'quote"and\\slash'
        raw = json.dumps({'source_input': json.dumps({'password': password}), 'json': {'password': password}})
        cleaned = json.loads(redactor.clean(raw))
        self.assertEqual(cleaned['json']['password'], '***')
        self.assertEqual(json.loads(cleaned['source_input'])['password'], '***')

    def test_original_401_preserved(self):
        original=openpyxl.load_workbook(ROOT.parent/'AnhMen_BlackBox_TestCases_DangKy_DangNhap_Dau.xlsx',read_only=True)
        normalized=openpyxl.load_workbook(ROOT/'test_cases.xlsx',read_only=True)
        source=list(original.active.values)[1:]
        target=list(normalized.active.values)[1:]
        self.assertEqual(len(source),401)
        self.assertEqual(len(target),401)
        for old,new in zip(source,target):
            self.assertEqual(tuple(old[:4]),tuple(new[:4]))
            self.assertEqual(tuple(old[4:7]),tuple(new[7:10]))
        self.assertEqual(len(read_cases(ROOT/'test_cases.xlsx')),401)
        original.close()
        normalized.close()

if __name__=='__main__':
    # Bất kỳ request HTTP nào thoát mock riêng của test đều bị chặn.
    with patch('requests.sessions.Session.request',side_effect=AssertionError('Network forbidden')):
        unittest.main(verbosity=2)
