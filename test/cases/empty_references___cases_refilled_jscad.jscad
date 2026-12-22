function hole_extrude_1_outline_fn(){
    return CAG.circle({"center":[0,0],"radius":3})
.extrude({ offset: [0, 0, 1] });
}




                function refilled_case_fn() {
                    

                // creating part 4 of case refilled
                let refilled__part_4 = hole_extrude_1_outline_fn();

                // make sure that rotations are relative
                let refilled__part_4_bounds = refilled__part_4.getBounds();
                let refilled__part_4_x = refilled__part_4_bounds[0].x + (refilled__part_4_bounds[1].x - refilled__part_4_bounds[0].x) / 2
                let refilled__part_4_y = refilled__part_4_bounds[0].y + (refilled__part_4_bounds[1].y - refilled__part_4_bounds[0].y) / 2
                refilled__part_4 = translate([-refilled__part_4_x, -refilled__part_4_y, 0], refilled__part_4);
                refilled__part_4 = rotate([0,0,0], refilled__part_4);
                refilled__part_4 = translate([refilled__part_4_x, refilled__part_4_y, 0], refilled__part_4);

                refilled__part_4 = translate([0,0,0], refilled__part_4);
                let result = refilled__part_4;
                
            
                    return result;
                }
            
            
        
            function main() {
                return refilled_case_fn();
            }

        